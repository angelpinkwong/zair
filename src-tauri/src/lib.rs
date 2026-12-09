use std::sync::{
    atomic::{AtomicU64, Ordering},
    Arc,
};
use std::time::Duration;

use serde::Serialize;
use tauri::{
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, LogicalSize, Manager, PhysicalPosition, State, WebviewWindow,
};

const COMPACT: (f64, f64) = (160.0, 42.0);
const TOP_MARGIN: f64 = 12.0;
const NATIVE_BLUR: bool = false;

#[derive(Serialize, Default, Clone)]
#[serde(rename_all = "camelCase")]
pub struct MediaInfo {
    pub session_id: String,
    pub has_session: bool,
    pub title: String,
    pub artist: String,
    pub source_app: String,
    pub is_playing: bool,
    pub can_skip: bool,
    pub position_secs: f64,
    pub duration_secs: f64,
    pub volume: f32,
    pub thumbnail: Option<String>,
}

// ───────────────────────── Windows media + WASAPI volume ─────────────────────────
#[cfg(windows)]
mod media {
    use super::MediaInfo;
    use base64::{engine::general_purpose::STANDARD, Engine};
    use std::collections::HashMap;
    use std::sync::{
        atomic::{AtomicU64, Ordering},
        Arc, Mutex,
    };
    use std::time::{Duration, SystemTime, UNIX_EPOCH};
    use tauri::{AppHandle, Emitter, Manager};
    use windows::core::Interface;
    use windows::Foundation::TypedEventHandler;
    use windows::Media::Control::{
        GlobalSystemMediaTransportControlsSession as Session,
        GlobalSystemMediaTransportControlsSessionManager as SessionManager,
        GlobalSystemMediaTransportControlsSessionMediaProperties as Props,
        GlobalSystemMediaTransportControlsSessionPlaybackStatus as Status,
    };
    use windows::Storage::Streams::{DataReader, IRandomAccessStream};
    use windows::Win32::Media::Audio::{
        eMultimedia, eRender, IAudioSessionControl2, IAudioSessionEnumerator,
        IAudioSessionManager2, IMMDeviceEnumerator, ISimpleAudioVolume, MMDeviceEnumerator,
    };
    use windows::Win32::System::Com::{
        CoCreateInstance, CoInitializeEx, CLSCTX_ALL, COINIT_MULTITHREADED,
    };
    use windows::Win32::System::Threading::{
        OpenProcess, QueryFullProcessImageNameW, PROCESS_NAME_WIN32,
        PROCESS_QUERY_LIMITED_INFORMATION,
    };

    const MAX_THUMB_BYTES: u64 = 2 * 1024 * 1024;
    const SETTLE_MS: u64 = 500;
    const TICKS_PER_SEC: f64 = 10_000_000.0;
    const UNIX_EPOCH_TICKS: i64 = 116_444_736_000_000_000;

    pub struct Media {
        manager: SessionManager,
        subs: Mutex<Vec<(Session, [i64; 3])>>,
        thumbs: Mutex<HashMap<String, Option<String>>>,
        settle: AtomicU64,
    }

    pub enum Control {
        Toggle,
        Next,
        Prev,
        SeekBy(f64),
        SeekTo(f64),
    }

    fn process_exe_name(pid: u32) -> Option<String> {
        if pid == 0 {
            return None;
        }
        unsafe {
            let handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid).ok()?;
            let mut buf = [0u16; 260];
            let mut len = buf.len() as u32;
            let ok = QueryFullProcessImageNameW(
                handle,
                PROCESS_NAME_WIN32,
                windows::core::PWSTR(buf.as_mut_ptr()),
                &mut len,
            )
            .is_ok();
            let _ = windows::Win32::Foundation::CloseHandle(handle);
            if !ok {
                return None;
            }
            let full = String::from_utf16_lossy(&buf[..len as usize]);
            full.rsplit('\\').next().map(|s| s.to_lowercase())
        }
    }

    fn match_app(aumid: &str, exe: &str) -> bool {
        let a = aumid.to_lowercase();
        let stem = exe.trim_end_matches(".exe");
        if a.contains(stem) {
            return true;
        }
        if a.contains("chrome") && exe.contains("chrome") {
            return true;
        }
        if a.contains("msedge") && exe.contains("msedge") {
            return true;
        }
        if a.contains("spotify") && exe.contains("spotify") {
            return true;
        }
        if a.contains("firefox") && exe.contains("firefox") {
            return true;
        }
        false
    }

    fn with_audio_sessions<F>(mut f: F)
    where
        F: FnMut(&str, &ISimpleAudioVolume),
    {
        unsafe {
            let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
            let Ok(enumerator): windows::core::Result<IMMDeviceEnumerator> =
                CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)
            else {
                return;
            };
            let Ok(device) = enumerator.GetDefaultAudioEndpoint(eRender, eMultimedia) else {
                return;
            };
            let Ok(mgr): windows::core::Result<IAudioSessionManager2> =
                device.Activate(CLSCTX_ALL, None)
            else {
                return;
            };
            let Ok(list): windows::core::Result<IAudioSessionEnumerator> =
                mgr.GetSessionEnumerator()
            else {
                return;
            };
            let count = list.GetCount().unwrap_or(0);
            for i in 0..count {
                let Ok(ctrl) = list.GetSession(i) else { continue };
                let Ok(ctrl2): windows::core::Result<IAudioSessionControl2> = ctrl.cast() else {
                    continue;
                };
                let pid = ctrl2.GetProcessId().unwrap_or(0);
                let Some(exe) = process_exe_name(pid) else {
                    continue;
                };
                if let Ok(vol) = ctrl.cast::<ISimpleAudioVolume>() {
                    f(&exe, &vol);
                }
            }
        }
    }

    #[cfg_attr(mobile, tauri::mobile_entry_point)]
    pub fn run() {
        tauri::Builder::default()
            .plugin(tauri_plugin_updater::Builder::new().build())
            .plugin(tauri_plugin_process::init())
            .run(tauri::generate_context!())
            .expect("error while running tauri application");
    }

    pub fn get_volume_for(aumid: &str) -> f32 {
        let mut found = 1.0_f32;
        with_audio_sessions(|exe, vol| {
            if match_app(aumid, exe) {
                if let Ok(v) = unsafe { vol.GetMasterVolume() } {
                    found = v;
                }
            }
        });
        found
    }

    pub fn set_volume_for(aumid: &str, volume: f32) -> Result<(), String> {
        let clamped = volume.clamp(0.0, 1.0);
        with_audio_sessions(|exe, vol| {
            if match_app(aumid, exe) {
                unsafe {
                    let _ = vol.SetMasterVolume(clamped, std::ptr::null());
                    let _ = vol.SetMute(clamped <= 0.001, std::ptr::null());
                }
            }
        });
        Ok(())
    }

    fn mime_of(b: &[u8]) -> &'static str {
        if b.starts_with(&[0xFF, 0xD8]) {
            "image/jpeg"
        } else if b.starts_with(&[0x89, b'P', b'N', b'G']) {
            "image/png"
        } else if b.starts_with(b"BM") {
            "image/bmp"
        } else if b.starts_with(b"RIFF") {
            "image/webp"
        } else {
            "image/png"
        }
    }

    fn read_thumbnail(props: &Props) -> Option<String> {
        let stream = props.Thumbnail().ok()?.OpenReadAsync().ok()?.get().ok()?;
        let ras: IRandomAccessStream = stream.cast().ok()?;
        let size = ras.Size().ok()?;
        if size == 0 || size > MAX_THUMB_BYTES {
            return None;
        }
        let input = ras.GetInputStreamAt(0).ok()?;
        let reader = DataReader::CreateDataReader(&input).ok()?;
        reader.LoadAsync(size as u32).ok()?.get().ok()?;
        let mut buf = vec![0u8; size as usize];
        reader.ReadBytes(&mut buf).ok()?;
        Some(format!(
            "data:{};base64,{}",
            mime_of(&buf),
            STANDARD.encode(&buf)
        ))
    }

    fn cached_thumbnail(media: &Media, key: String, props: &Props) -> Option<String> {
        let mut c = media.thumbs.lock().unwrap();
        if let Some(Some(t)) = c.get(&key) {
            return Some(t.clone());
        }
        let t = read_thumbnail(props);
        c.insert(key, t.clone());
        t
    }

    fn read_one(media: &Media, s: &Session, idx: usize) -> windows::core::Result<MediaInfo> {
        let props = s.TryGetMediaPropertiesAsync()?.get()?;
        let pb_info = s.GetPlaybackInfo()?;
        let playing = pb_info.PlaybackStatus()? == Status::Playing;
        let controls = pb_info.Controls()?;
        let can_skip = controls.IsNextEnabled().unwrap_or(false)
            || controls.IsPreviousEnabled().unwrap_or(false);

        let title = props.Title().map(|v| v.to_string()).unwrap_or_default();
        let mut artist = props.Artist().map(|v| v.to_string()).unwrap_or_default();
        if artist.is_empty() {
            artist = props.Subtitle().map(|v| v.to_string()).unwrap_or_default();
        }
        let source_app = s
            .SourceAppUserModelId()
            .map(|v| v.to_string())
            .unwrap_or_default();

        let session_id = format!("{source_app}::{idx}");
        let key = format!("{title}\u{1}{artist}\u{1}{source_app}");
        let thumbnail = cached_thumbnail(media, key, &props);
        let volume = get_volume_for(&source_app);

        let tl = s.GetTimelineProperties()?;
        let start = tl.StartTime()?.Duration;
        let end = tl.EndTime()?.Duration;
        let raw = tl.Position()?.Duration;
        let last = tl.LastUpdatedTime()?.UniversalTime;

        let duration = ((end - start) as f64 / TICKS_PER_SEC).max(0.0);
        let snapshot = (raw - start) as f64 / TICKS_PER_SEC;
        let mut pos = snapshot;

        if playing && last > 0 {
            let now = SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .map(|d| (d.as_nanos() / 100) as i64)
                .unwrap_or(0)
                + UNIX_EPOCH_TICKS;
            let elapsed = (now - last) as f64 / TICKS_PER_SEC;
            if elapsed > 0.0 && elapsed < 86_400.0 {
                pos += elapsed;
            }
        }
        if duration > 0.0 && pos > duration + 1.0 {
            pos = snapshot;
        }

        Ok(MediaInfo {
            session_id,
            has_session: true,
            title,
            artist,
            source_app,
            is_playing: playing,
            can_skip,
            position_secs: pos.clamp(0.0, duration),
            duration_secs: duration,
            volume,
            thumbnail,
        })
    }

    fn read_all(media: &Media) -> Vec<MediaInfo> {
        let Ok(sessions) = media.manager.GetSessions() else {
            return Vec::new();
        };
        let count = sessions.Size().unwrap_or(0);
        let mut out = Vec::with_capacity(count as usize);
        for i in 0..count {
            if let Ok(s) = sessions.GetAt(i) {
                if let Ok(info) = read_one(media, &s, i as usize) {
                    if !info.title.is_empty() || !info.source_app.is_empty() {
                        out.push(info);
                    }
                }
            }
        }
        out
    }

    fn emit(app: &AppHandle, media: &Media) {
        let _ = app.emit("media-changed", read_all(media));
    }

    fn notify(app: &AppHandle, media: &Arc<Media>) {
        emit(app, media);
        let id = media.settle.fetch_add(1, Ordering::SeqCst) + 1;
        let (app, media) = (app.clone(), media.clone());
        std::thread::spawn(move || {
            std::thread::sleep(Duration::from_millis(SETTLE_MS));
            if media.settle.load(Ordering::SeqCst) == id {
                emit(&app, &media);
            }
        });
    }

    fn hook_all(app: &AppHandle, media: &Arc<Media>) {
        let mut subs = media.subs.lock().unwrap();
        for (old, t) in subs.drain(..) {
            let _ = old.RemoveMediaPropertiesChanged(t[0]);
            let _ = old.RemovePlaybackInfoChanged(t[1]);
            let _ = old.RemoveTimelinePropertiesChanged(t[2]);
        }
        if let Ok(sessions) = media.manager.GetSessions() {
            let count = sessions.Size().unwrap_or(0);
            for i in 0..count {
                if let Ok(s) = sessions.GetAt(i) {
                    let (a, m) = (app.clone(), media.clone());
                    let Ok(t0) = s.MediaPropertiesChanged(&TypedEventHandler::new(move |_, _| {
                        notify(&a, &m);
                        Ok(())
                    })) else {
                        continue;
                    };
                    let (a, m) = (app.clone(), media.clone());
                    let Ok(t1) = s.PlaybackInfoChanged(&TypedEventHandler::new(move |_, _| {
                        notify(&a, &m);
                        Ok(())
                    })) else {
                        continue;
                    };
                    let (a, m) = (app.clone(), media.clone());
                    let Ok(t2) =
                        s.TimelinePropertiesChanged(&TypedEventHandler::new(move |_, _| {
                            notify(&a, &m);
                            Ok(())
                        }))
                    else {
                        continue;
                    };
                    subs.push((s, [t0, t1, t2]));
                }
            }
        }
        drop(subs);
        notify(app, media);
    }

    pub fn init(app: AppHandle) {
        std::thread::spawn(move || {
            let Ok(manager) = SessionManager::RequestAsync().and_then(|o| o.get()) else {
                return;
            };
            let media = Arc::new(Media {
                manager: manager.clone(),
                subs: Mutex::new(Vec::new()),
                thumbs: Mutex::new(HashMap::new()),
                settle: AtomicU64::new(0),
            });
            app.manage(media.clone());
            hook_all(&app, &media);

            let (a, m) = (app.clone(), media.clone());
            let _ = manager.SessionsChanged(&TypedEventHandler::new(move |_, _| {
                hook_all(&a, &m);
                Ok(())
            }));
            let (a, m) = (app.clone(), media.clone());
            let _ = manager.CurrentSessionChanged(&TypedEventHandler::new(move |_, _| {
                hook_all(&a, &m);
                Ok(())
            }));
        });
    }

    pub fn info_all(app: &AppHandle) -> Vec<MediaInfo> {
        app.try_state::<Arc<Media>>()
            .map(|m| read_all(&m))
            .unwrap_or_default()
    }

    fn find_session(media: &Media, session_id: &str) -> Option<(Session, usize)> {
        let sessions = media.manager.GetSessions().ok()?;
        let count = sessions.Size().unwrap_or(0);
        for i in 0..count {
            if let Ok(s) = sessions.GetAt(i) {
                let src = s
                    .SourceAppUserModelId()
                    .map(|v| v.to_string())
                    .unwrap_or_default();
                let id = format!("{src}::{i}");
                if id == session_id {
                    return Some((s, i as usize));
                }
            }
        }
        media.manager.GetCurrentSession().ok().map(|s| (s, 0))
    }

    pub fn control(app: &AppHandle, session_id: &str, op: Control) -> Result<bool, String> {
        let media = app
            .try_state::<Arc<Media>>()
            .ok_or("media session not ready")?;
        let (s, idx) = find_session(&media, session_id).ok_or("session not found")?;
        match op {
            Control::Toggle => s
                .TryTogglePlayPauseAsync()
                .and_then(|o| o.get())
                .map_err(|e| e.to_string()),
            Control::Next => s
                .TrySkipNextAsync()
                .and_then(|o| o.get())
                .map_err(|e| e.to_string()),
            Control::Prev => s
                .TrySkipPreviousAsync()
                .and_then(|o| o.get())
                .map_err(|e| e.to_string()),
            Control::SeekBy(delta_secs) => {
                let info = read_one(&media, &s, idx).map_err(|e| e.to_string())?;
                let start = s
                    .GetTimelineProperties()
                    .and_then(|tl| tl.StartTime())
                    .map(|t| t.Duration)
                    .unwrap_or(0);
                let target_secs = if info.duration_secs > 0.0 {
                    (info.position_secs + delta_secs).clamp(0.0, info.duration_secs)
                } else {
                    (info.position_secs + delta_secs).max(0.0)
                };
                let target_ticks = start + (target_secs * TICKS_PER_SEC) as i64;
                let res = s
                    .TryChangePlaybackPositionAsync(target_ticks)
                    .and_then(|o| o.get())
                    .map_err(|e| e.to_string())?;
                notify(app, &media);
                Ok(res)
            }
            Control::SeekTo(target_secs) => {
                let start = s
                    .GetTimelineProperties()
                    .and_then(|tl| tl.StartTime())
                    .map(|t| t.Duration)
                    .unwrap_or(0);
                let target_ticks = start + (target_secs.max(0.0) * TICKS_PER_SEC) as i64;
                let res = s
                    .TryChangePlaybackPositionAsync(target_ticks)
                    .and_then(|o| o.get())
                    .map_err(|e| e.to_string())?;
                notify(app, &media);
                Ok(res)
            }
        }
    }

    pub fn set_app_vol(app: &AppHandle, session_id: &str, volume: f32) -> Result<(), String> {
        let aumid = session_id.split("::").next().unwrap_or(session_id);
        set_volume_for(aumid, volume)?;
        if let Some(media) = app.try_state::<Arc<Media>>() {
            emit(app, &media);
        }
        Ok(())
    }
}

#[cfg(not(windows))]
mod media {
    use super::MediaInfo;
    use tauri::AppHandle;

    #[allow(dead_code)]
    pub enum Control {
        Toggle,
        Next,
        Prev,
        SeekBy(f64),
        SeekTo(f64),
    }

    pub fn init(_: AppHandle) {}
    pub fn info_all(_: &AppHandle) -> Vec<MediaInfo> {
        Vec::new()
    }
    pub fn control(_: &AppHandle, _: &str, _: Control) -> Result<bool, String> {
        Err("media control is only implemented on Windows".into())
    }
    pub fn set_app_vol(_: &AppHandle, _: &str, _: f32) -> Result<(), String> {
        Err("volume control is only implemented on Windows".into())
    }
}

// ───────────────────────────── Commands ─────────────────────────────
#[tauri::command]
async fn get_media_sessions(app: AppHandle) -> Vec<MediaInfo> {
    tauri::async_runtime::spawn_blocking(move || media::info_all(&app))
        .await
        .unwrap_or_default()
}

async fn run_control(app: AppHandle, session_id: String, c: media::Control) -> Result<bool, String> {
    tauri::async_runtime::spawn_blocking(move || media::control(&app, &session_id, c))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn toggle_play_pause(app: AppHandle, session_id: String) -> Result<bool, String> {
    run_control(app, session_id, media::Control::Toggle).await
}

#[tauri::command]
async fn next_track(app: AppHandle, session_id: String) -> Result<bool, String> {
    run_control(app, session_id, media::Control::Next).await
}

#[tauri::command]
async fn prev_track(app: AppHandle, session_id: String) -> Result<bool, String> {
    run_control(app, session_id, media::Control::Prev).await
}

#[tauri::command]
async fn seek_by(app: AppHandle, session_id: String, delta: f64) -> Result<bool, String> {
    run_control(app, session_id, media::Control::SeekBy(delta)).await
}

#[tauri::command]
async fn seek_to(app: AppHandle, session_id: String, position: f64) -> Result<bool, String> {
    run_control(app, session_id, media::Control::SeekTo(position)).await
}

#[tauri::command]
async fn set_app_volume(app: AppHandle, session_id: String, volume: f32) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || media::set_app_vol(&app, &session_id, volume))
        .await
        .map_err(|e| e.to_string())?
}

struct ResizeGen(Arc<AtomicU64>);

fn place(window: &WebviewWindow, w: f64, h: f64) {
    let Some(mon) = window
        .current_monitor()
        .ok()
        .flatten()
        .or_else(|| window.primary_monitor().ok().flatten())
    else {
        return;
    };
    let s = mon.scale_factor();
    let (mp, ms) = (mon.position(), mon.size());
    let x = mp.x as f64 + (ms.width as f64 - w * s) / 2.0;
    let top = if h <= 20.0 { 0.0 } else { TOP_MARGIN };
    let y = mp.y as f64 + top * s;
    let _ = window.set_size(LogicalSize::new(w, h));
    let _ = window.set_position(PhysicalPosition::new(x.round() as i32, y.round() as i32));
}

#[tauri::command]
fn resize_island(
    window: WebviewWindow,
    anim: State<'_, ResizeGen>,
    width: f64,
    height: f64,
) -> Result<(), String> {
    let scale = window.scale_factor().map_err(|e| e.to_string())?;
    let size = window.inner_size().map_err(|e| e.to_string())?;
    let (fw, fh) = (size.width as f64 / scale, size.height as f64 / scale);

    let id = anim.0.fetch_add(1, Ordering::SeqCst) + 1;
    let latest = anim.0.clone();
    std::thread::spawn(move || {
        const STEPS: u32 = 10;
        for i in 1..=STEPS {
            if latest.load(Ordering::SeqCst) != id {
                return;
            }
            let t = i as f64 / STEPS as f64;
            let e = 1.0 - (1.0 - t).powi(3);
            place(&window, fw + (width - fw) * e, fh + (height - fh) * e);
            std::thread::sleep(Duration::from_millis(14));
        }
    });
    Ok(())
}

// ─────────────────────────────── Tray ───────────────────────────────
fn toggle_visibility(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        if w.is_visible().unwrap_or(false) {
            let _ = w.hide();
        } else {
            let _ = w.show();
        }
    }
}

fn build_tray(app: &AppHandle) -> tauri::Result<()> {
    let toggle = MenuItem::with_id(app, "toggle", "Show / Hide", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "Quit ZAIR", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&toggle, &quit])?;

    TrayIconBuilder::with_id("main")
        .icon(app.default_window_icon().unwrap().clone())
        .tooltip("ZAIR")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id.as_ref() {
            "toggle" => toggle_visibility(app),
            "quit" => app.exit(0),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                toggle_visibility(tray.app_handle());
            }
        })
        .build(app)?;
    Ok(())
}

// ─────────────────────────────── Entry ───────────────────────────────
pub fn run() {
    tauri::Builder::default()
        .manage(ResizeGen(Arc::new(AtomicU64::new(0))))
        .invoke_handler(tauri::generate_handler![
            get_media_sessions,
            toggle_play_pause,
            next_track,
            prev_track,
            seek_by,
            seek_to,
            set_app_volume,
            resize_island
        ])
        .setup(|app| {
            let window = app.get_webview_window("main").expect("main window missing");

            #[cfg(windows)]
            {
                if NATIVE_BLUR {
                    let _ = window_vibrancy::apply_acrylic(&window, Some((18, 18, 20, 120)));
                }
            }
            #[cfg(target_os = "macos")]
            {
                if NATIVE_BLUR {
                    use window_vibrancy::{apply_vibrancy, NSVisualEffectMaterial};
                    let _ = apply_vibrancy(
                        &window,
                        NSVisualEffectMaterial::HudWindow,
                        None,
                        Some(21.0),
                    );
                }
            }

            place(&window, COMPACT.0, COMPACT.1);
            let _ = window.show();

            build_tray(app.handle())?;
            media::init(app.handle().clone());
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running ZAIR");
}