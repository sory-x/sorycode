use std::{
  net::TcpListener,
  path::PathBuf,
  process::{Child, Command, Stdio},
  sync::Mutex,
};

use serde::Serialize;
use tauri::{AppHandle, Manager, State};

#[derive(Default)]
struct SidecarState {
  child: Mutex<Option<Child>>,
  ready: Mutex<Option<ServerReadyData>>,
}

#[derive(Clone, Serialize)]
struct ServerReadyData {
  url: String,
  username: Option<String>,
  password: Option<String>,
}

fn free_port() -> Result<u16, String> {
  TcpListener::bind("127.0.0.1:0")
    .map_err(|err| err.to_string())?
    .local_addr()
    .map(|addr| addr.port())
    .map_err(|err| err.to_string())
}

fn sorycode_dir() -> Result<PathBuf, String> {
  let tauri_dir = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
  tauri_dir
    .parent()
    .and_then(|desktop| desktop.parent())
    .map(|packages| packages.join("sorycode"))
    .ok_or_else(|| "Unable to resolve packages/sorycode directory".to_string())
}

#[tauri::command]
async fn await_initialization(state: State<'_, SidecarState>) -> Result<ServerReadyData, String> {
  if let Some(ready) = state.ready.lock().map_err(|err| err.to_string())?.clone() {
    return Ok(ready);
  }

  let port = free_port()?;
  let password = format!("sorycode-{}", port);
  let mut command = Command::new("bun");
  command
    .arg("run")
    .arg("--conditions=browser")
    .arg("src/index.ts")
    .arg("serve")
    .arg("--hostname")
    .arg("127.0.0.1")
    .arg("--port")
    .arg(port.to_string())
    .current_dir(sorycode_dir()?)
    .env("SORYCODE_CLIENT", "desktop")
    .env("SORYCODE_SERVER_USERNAME", "sorycode")
    .env("SORYCODE_SERVER_PASSWORD", &password)
    .stdout(Stdio::null())
    .stderr(Stdio::null());

  let child = command.spawn().map_err(|err| err.to_string())?;
  let ready = ServerReadyData {
    url: format!("http://127.0.0.1:{}", port),
    username: Some("sorycode".to_string()),
    password: Some(password),
  };

  *state.child.lock().map_err(|err| err.to_string())? = Some(child);
  *state.ready.lock().map_err(|err| err.to_string())? = Some(ready.clone());
  Ok(ready)
}

#[tauri::command]
async fn kill_sidecar(state: State<'_, SidecarState>) -> Result<(), String> {
  if let Some(mut child) = state.child.lock().map_err(|err| err.to_string())?.take() {
    let _ = child.kill();
  }
  *state.ready.lock().map_err(|err| err.to_string())? = None;
  Ok(())
}

#[tauri::command]
async fn open_directory_picker() -> Result<Option<String>, String> {
  Ok(None)
}

#[tauri::command]
async fn open_file_picker() -> Result<Option<String>, String> {
  Ok(None)
}

#[tauri::command]
async fn save_file_picker() -> Result<Option<String>, String> {
  Ok(None)
}

#[tauri::command]
async fn open_link(url: String) -> Result<(), String> {
  let opener = if cfg!(target_os = "macos") {
    ("open", vec![url])
  } else if cfg!(target_os = "windows") {
    ("cmd", vec!["/C".to_string(), "start".to_string(), url])
  } else {
    ("xdg-open", vec![url])
  };
  Command::new(opener.0)
    .args(opener.1)
    .spawn()
    .map(|_| ())
    .map_err(|err| err.to_string())
}

#[tauri::command]
async fn open_path(path: String, app: Option<String>) -> Result<(), String> {
  let mut command = if cfg!(target_os = "macos") {
    let mut command = Command::new("open");
    if let Some(app) = app {
      command.arg("-a").arg(app);
    }
    command.arg(path);
    command
  } else {
    let mut command = Command::new(app.unwrap_or_else(|| "xdg-open".to_string()));
    command.arg(path);
    command
  };
  command.spawn().map(|_| ()).map_err(|err| err.to_string())
}

#[tauri::command]
async fn set_window_focus(app: AppHandle) -> Result<(), String> {
  if let Some(window) = app.get_webview_window("main") {
    window.set_focus().map_err(|err| err.to_string())?;
  }
  Ok(())
}

#[tauri::command]
async fn show_window(app: AppHandle) -> Result<(), String> {
  if let Some(window) = app.get_webview_window("main") {
    window.show().map_err(|err| err.to_string())?;
  }
  Ok(())
}

#[tauri::command]
async fn relaunch(app: AppHandle) -> Result<(), String> {
  app.restart();
}

#[tauri::command]
async fn set_background_color(_color: String) -> Result<(), String> {
  Ok(())
}

pub fn run() {
  tauri::Builder::default()
    .manage(SidecarState::default())
    .invoke_handler(tauri::generate_handler![
      await_initialization,
      kill_sidecar,
      open_directory_picker,
      open_file_picker,
      save_file_picker,
      open_link,
      open_path,
      set_window_focus,
      show_window,
      relaunch,
      set_background_color,
    ])
    .run(tauri::generate_context!())
    .expect("error while running SoryCode desktop");
}
