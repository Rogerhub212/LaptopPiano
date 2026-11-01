#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod app;
mod audio;
mod fonts;
mod keymap;
mod piano;
mod render;
mod storage;

fn main() -> eframe::Result {
    let args: Vec<String> = std::env::args().collect();
    if let [_, flag, path] = args.as_slice() {
        if flag == "--render-wav" {
            render::render_demo(path).expect("writing the WAV file");
            return Ok(());
        }
    }
    // A .mid path as the only argument opens it straight away.
    let open = args
        .get(1)
        .filter(|a| a.to_lowercase().ends_with(".mid") || a.to_lowercase().ends_with(".midi"))
        .map(std::path::PathBuf::from);
    let options = eframe::NativeOptions {
        viewport: eframe::egui::ViewportBuilder::default()
            .with_title("LaptopPiano 键盘钢琴")
            .with_inner_size([1000.0, 680.0])
            .with_min_inner_size([760.0, 520.0])
            .with_drag_and_drop(true)
            .with_icon(
                eframe::icon_data::from_png_bytes(include_bytes!("../../../assets/icon-256.png"))
                    .expect("bundled icon is a valid PNG"),
            ),
        ..Default::default()
    };
    eframe::run_native(
        "LaptopPiano",
        options,
        Box::new(|cc| {
            fonts::install(&cc.egui_ctx);
            Ok(Box::new(app::PianoApp::new(cc, open)))
        }),
    )
}
