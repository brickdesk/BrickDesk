use tauri::{
    menu::{Menu, MenuItem, PredefinedMenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Manager, WindowEvent,
};
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};
use tauri_plugin_notification::NotificationExt;

fn toggle_main_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let is_visible = window.is_visible().unwrap_or(false);
        if is_visible {
            let _ = window.hide();
        } else {
            let _ = window.show();
            let _ = window.unminimize();
            let _ = window.set_focus();
        }
    }
}

fn show_main_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

fn hide_main_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.hide();
    }
}

fn emit_frontend_event(app: &AppHandle, event_name: &str) {
    show_main_window(app);
    if let Some(window) = app.get_webview_window("main") {
        let script = format!("window.dispatchEvent(new CustomEvent('{event_name}'))");
        let _ = window.eval(&script);
    }
}

#[tauri::command]
fn send_desktop_notification(app: AppHandle, title: String, body: String) -> Result<(), String> {
    app.notification()
        .builder()
        .title(title)
        .body(body)
        .show()
        .map_err(|err| err.to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let toggle_shortcut = Shortcut::new(Some(Modifiers::ALT), Code::Space);

    tauri::Builder::default()
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(move |app, shortcut, event| {
                    if shortcut == &toggle_shortcut && event.state() == ShortcutState::Pressed {
                        toggle_main_window(app);
                    }
                })
                .build(),
        )
        .plugin(tauri_plugin_notification::init())
        .invoke_handler(tauri::generate_handler![send_desktop_notification])
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                // 点击窗口关闭按钮时隐藏至系统托盘，保持后台常驻
                api.prevent_close();
                let _ = window.hide();
            }
        })
        .setup(move |app| {
            // 注册全局呼出快捷键 Alt + Space
            let _ = app.global_shortcut().register(toggle_shortcut);

            // 分组优化后的系统托盘右键菜单
            let show_item =
                MenuItem::with_id(app, "show", "打开工作台", true, Some("Alt+Space"))?;
            let hide_item =
                MenuItem::with_id(app, "hide", "隐藏到托盘", true, None::<&str>)?;
            let sep1 = PredefinedMenuItem::separator(app)?;
            let quick_item =
                MenuItem::with_id(app, "quick", "快捷记账与指令", true, Some("Ctrl+J"))?;
            let search_item =
                MenuItem::with_id(app, "search", "全局搜索", true, Some("Ctrl+K"))?;
            let ai_item =
                MenuItem::with_id(app, "ai", "AI 副驾拆解", true, None::<&str>)?;
            let sep2 = PredefinedMenuItem::separator(app)?;
            let settings_item =
                MenuItem::with_id(app, "settings", "同步与设置", true, None::<&str>)?;
            let sep3 = PredefinedMenuItem::separator(app)?;
            let quit_item =
                MenuItem::with_id(app, "quit", "退出 BrickDesk 拼格", true, None::<&str>)?;

            let menu = Menu::with_items(
                app,
                &[
                    &show_item,
                    &hide_item,
                    &sep1,
                    &quick_item,
                    &search_item,
                    &ai_item,
                    &sep2,
                    &settings_item,
                    &sep3,
                    &quit_item,
                ],
            )?;

            let mut tray_builder = TrayIconBuilder::new()
                .menu(&menu)
                .tooltip("BrickDesk 拼格 — 个人高效工作台")
                .show_menu_on_left_click(false)
                .on_menu_event(|app, event| match event.id().as_ref() {
                    "show" => show_main_window(app),
                    "hide" => hide_main_window(app),
                    "quick" => emit_frontend_event(app, "brickdesk:open-quick-command"),
                    "search" => emit_frontend_event(app, "brickdesk:open-search"),
                    "ai" => emit_frontend_event(app, "brickdesk:open-ai"),
                    "settings" => emit_frontend_event(app, "brickdesk:open-settings"),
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
                        toggle_main_window(tray.app_handle());
                    }
                });

            if let Some(icon) = app.default_window_icon() {
                tray_builder = tray_builder.icon(icon.clone());
            }

            let _ = tray_builder.build(app)?;
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("启动 BrickDesk 拼格桌面端失败");
}
