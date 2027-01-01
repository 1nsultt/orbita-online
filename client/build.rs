fn main() {
    println!("cargo:rerun-if-changed=ui/icon.ico");
    let mut res = winresource::WindowsResource::new();
    if let Some(dir) = std::env::var_os("PATH")
        .and_then(|s| std::env::split_paths(&s).find(|p| p.join("rc.exe").is_file()))
    {
        res.set_toolkit_path(&dir.to_string_lossy());
    }
    res.set_icon("ui/icon.ico")
        .set("ProductName", "Orbita")
        .set("FileDescription", "Orbita Online game launcher")
        .compile()
        .unwrap();
}
