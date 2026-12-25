use std::path::Path;
use std::sync::Mutex;

use gph_core::index::IndexedNote;
use gph_core::{Index, NoteLinks, SearchHit, TagCount, ThemeConfig, Vault};
use notify::{Event, RecommendedWatcher, RecursiveMode, Watcher};
use serde::Serialize;
use tauri::{AppHandle, Emitter, State};

struct AppContext {
    vault: Vault,
    index: Index,
    _watcher: Option<RecommendedWatcher>,
}

#[derive(Default)]
struct AppState(Mutex<Option<AppContext>>);

#[derive(Debug, Serialize)]
struct VaultInfo {
    root: String,
    note_count: usize,
}

#[derive(Debug, Serialize)]
struct DailyNoteResult {
    path: String,
    created: bool,
}

fn map_err(err: impl ToString) -> String {
    err.to_string()
}

fn start_watcher(app: &AppHandle, root: &Path) -> Option<RecommendedWatcher> {
    let handle = app.clone();
    let mut watcher = notify::recommended_watcher(move |res: notify::Result<Event>| {
        if let Ok(event) = res {
            let touches_md = event.paths.iter().any(|p| {
                let s = p.to_string_lossy();
                !s.contains("/.gph/")
                    && !s.contains("\\.gph\\")
                    && p.extension()
                        .and_then(|e| e.to_str())
                        .map(|e| e.eq_ignore_ascii_case("md"))
                        .unwrap_or(false)
            });
            if touches_md {
                let _ = handle.emit("vault-changed", ());
            }
        }
    })
    .ok()?;
    watcher.watch(root, RecursiveMode::Recursive).ok()?;
    Some(watcher)
}

fn with_ctx<T>(
    state: &State<'_, AppState>,
    f: impl FnOnce(&mut AppContext) -> Result<T, String>,
) -> Result<T, String> {
    let mut guard = state
        .0
        .lock()
        .map_err(|_| "failed to lock app state".to_string())?;
    let ctx = guard
        .as_mut()
        .ok_or_else(|| "no vault is currently open".to_string())?;
    f(ctx)
}

fn set_active_vault(
    app: &AppHandle,
    state: &State<'_, AppState>,
    vault: Vault,
) -> Result<VaultInfo, String> {
    let index = Index::open_and_sync(&vault).map_err(map_err)?;
    let note_count = index.list_notes().map_err(map_err)?.len();
    let watcher = start_watcher(app, vault.root());
    let info = VaultInfo {
        root: vault.root().to_string_lossy().into_owned(),
        note_count,
    };
    let mut guard = state
        .0
        .lock()
        .map_err(|_| "failed to lock app state".to_string())?;
    *guard = Some(AppContext {
        vault,
        index,
        _watcher: watcher,
    });
    Ok(info)
}

#[tauri::command]
fn open_vault(path: String, app: AppHandle, state: State<'_, AppState>) -> Result<VaultInfo, String> {
    let vault = Vault::open(&path).map_err(map_err)?;
    set_active_vault(&app, &state, vault)
}

#[tauri::command]
fn init_vault(path: String, app: AppHandle, state: State<'_, AppState>) -> Result<VaultInfo, String> {
    let vault = Vault::init(&path).map_err(map_err)?;
    set_active_vault(&app, &state, vault)
}

#[tauri::command]
fn get_vault_info(state: State<'_, AppState>) -> Result<Option<VaultInfo>, String> {
    let guard = state
        .0
        .lock()
        .map_err(|_| "failed to lock app state".to_string())?;
    match guard.as_ref() {
        Some(ctx) => Ok(Some(VaultInfo {
            root: ctx.vault.root().to_string_lossy().into_owned(),
            note_count: ctx.index.list_notes().map_err(map_err)?.len(),
        })),
        None => Ok(None),
    }
}

#[tauri::command]
fn list_notes(state: State<'_, AppState>) -> Result<Vec<IndexedNote>, String> {
    with_ctx(&state, |ctx| {
        ctx.index.sync(&ctx.vault).map_err(map_err)?;
        ctx.index.list_notes().map_err(map_err)
    })
}

#[tauri::command]
fn read_note(path: String, state: State<'_, AppState>) -> Result<String, String> {
    with_ctx(&state, |ctx| ctx.vault.read_note(&path).map_err(map_err))
}

#[tauri::command]
fn save_note(path: String, content: String, state: State<'_, AppState>) -> Result<(), String> {
    with_ctx(&state, |ctx| {
        ctx.vault.write_note(&path, &content).map_err(map_err)?;
        ctx.index.refresh_note(&ctx.vault, &path).map_err(map_err)
    })
}

#[tauri::command]
fn create_note(title: String, state: State<'_, AppState>) -> Result<String, String> {
    with_ctx(&state, |ctx| {
        let rel = ctx.vault.create_note(&title).map_err(map_err)?;
        ctx.index.refresh_note(&ctx.vault, &rel).map_err(map_err)?;
        Ok(rel)
    })
}

#[tauri::command]
fn create_note_in(folder: String, title: String, state: State<'_, AppState>) -> Result<String, String> {
    with_ctx(&state, |ctx| {
        let rel = ctx.vault.create_note_in(&folder, &title).map_err(map_err)?;
        ctx.index.refresh_note(&ctx.vault, &rel).map_err(map_err)?;
        Ok(rel)
    })
}

#[tauri::command]
fn rename_note(old_path: String, new_path: String, state: State<'_, AppState>) -> Result<String, String> {
    with_ctx(&state, |ctx| {
        let (moved, _report) = ctx
            .vault
            .rename_note_with_links(&old_path, &new_path, false)
            .map_err(map_err)?;
        ctx.index.sync(&ctx.vault).map_err(map_err)?;
        Ok(moved)
    })
}

#[tauri::command]
fn get_unlinked_mentions(
    note_path: String,
    state: State<'_, AppState>,
) -> Result<Vec<gph_core::MentionHit>, String> {
    with_ctx(&state, |ctx| {
        ctx.index
            .unlinked_mentions(&ctx.vault, &note_path)
            .map_err(map_err)
    })
}

#[tauri::command]
fn linkify_unlinked_mention(
    source_path: String,
    line_number: usize,
    matched_text: String,
    target_stem: String,
    state: State<'_, AppState>,
) -> Result<bool, String> {
    with_ctx(&state, |ctx| {
        let raw = ctx.vault.read_note(&source_path).map_err(map_err)?;
        if let Some(updated) =
            gph_core::linkify_mention(&raw, line_number, &matched_text, &target_stem)
        {
            ctx.vault.write_note(&source_path, &updated).map_err(map_err)?;
            ctx.index.refresh_note(&ctx.vault, &source_path).map_err(map_err)?;
            Ok(true)
        } else {
            Ok(false)
        }
    })
}

#[tauri::command]
fn delete_note(path: String, state: State<'_, AppState>) -> Result<(), String> {
    with_ctx(&state, |ctx| {
        ctx.vault.delete_note(&path).map_err(map_err)?;
        ctx.index.sync(&ctx.vault).map_err(map_err)
    })
}

#[tauri::command]
fn open_daily_note(state: State<'_, AppState>) -> Result<DailyNoteResult, String> {
    with_ctx(&state, |ctx| {
        let (path, created) = ctx.vault.ensure_daily_note(None).map_err(map_err)?;
        ctx.index.refresh_note(&ctx.vault, &path).map_err(map_err)?;
        Ok(DailyNoteResult { path, created })
    })
}

#[tauri::command]
fn search_notes(
    query: String,
    limit: Option<usize>,
    state: State<'_, AppState>,
) -> Result<Vec<SearchHit>, String> {
    with_ctx(&state, |ctx| {
        ctx.index.search(&query, limit.unwrap_or(25)).map_err(map_err)
    })
}

#[tauri::command]
fn get_links(path: String, state: State<'_, AppState>) -> Result<Option<NoteLinks>, String> {
    with_ctx(&state, |ctx| ctx.index.get_links(&path).map_err(map_err))
}

#[tauri::command]
fn list_tags(state: State<'_, AppState>) -> Result<Vec<TagCount>, String> {
    with_ctx(&state, |ctx| ctx.index.list_tags().map_err(map_err))
}

#[tauri::command]
fn get_theme(state: State<'_, AppState>) -> Result<ThemeConfig, String> {
    let guard = state
        .0
        .lock()
        .map_err(|_| "failed to lock app state".to_string())?;
    match guard.as_ref() {
        Some(ctx) => Ok(ThemeConfig::load_for_vault(ctx.vault.root())),
        None => Ok(ThemeConfig::default()),
    }
}

#[tauri::command]
fn save_theme(config: ThemeConfig, state: State<'_, AppState>) -> Result<String, String> {
    with_ctx(&state, |ctx| {
        let target = ThemeConfig::vault_theme_path(ctx.vault.root());
        config.save_to(&target).map_err(map_err)?;
        Ok(target.to_string_lossy().into_owned())
    })
}

#[tauri::command]
fn list_theme_presets(state: State<'_, AppState>) -> Vec<String> {
    let guard = state.0.lock().ok();
    match guard.as_ref().and_then(|g| g.as_ref()) {
        Some(ctx) => ThemeConfig::list_all_presets(ctx.vault.root()),
        None => ThemeConfig::preset_names()
            .iter()
            .map(|s| s.to_string())
            .collect(),
    }
}

#[tauri::command]
fn apply_theme_preset(preset: String, state: State<'_, AppState>) -> Result<ThemeConfig, String> {
    let root = {
        let guard = state
            .0
            .lock()
            .map_err(|_| "failed to lock app state".to_string())?;
        guard.as_ref().map(|ctx| ctx.vault.root().to_path_buf())
    };
    let cfg = match root.as_deref() {
        Some(r) => ThemeConfig::load_preset(r, &preset).map_err(map_err)?,
        None => ThemeConfig::from_preset(&preset).map_err(map_err)?,
    };
    if let Some(r) = root {
        let target = ThemeConfig::vault_theme_path(&r);
        cfg.save_to(&target).map_err(map_err)?;
    }
    Ok(cfg)
}

#[tauri::command]
fn get_outline(note_path: String, state: State<'_, AppState>) -> Result<Vec<gph_core::HeadingItem>, String> {
    with_ctx(&state, |ctx| {
        let raw = ctx.vault.read_note(&note_path).map_err(map_err)?;
        Ok(gph_core::extract_headings(&raw))
    })
}

#[tauri::command]
fn get_bookmarks(state: State<'_, AppState>) -> Result<gph_core::Bookmarks, String> {
    with_ctx(&state, |ctx| Ok(gph_core::Bookmarks::load_for_vault(ctx.vault.root())))
}

#[tauri::command]
fn toggle_bookmark(note_path: String, state: State<'_, AppState>) -> Result<gph_core::Bookmarks, String> {
    with_ctx(&state, |ctx| {
        let mut bm = gph_core::Bookmarks::load_for_vault(ctx.vault.root());
        bm.toggle_note(&note_path);
        bm.save_for_vault(ctx.vault.root()).map_err(map_err)?;
        Ok(bm)
    })
}

#[tauri::command]
fn rename_tag(
    old_tag: String,
    new_tag: String,
    state: State<'_, AppState>,
) -> Result<gph_core::RefactorReport, String> {
    with_ctx(&state, |ctx| {
        let report = ctx.vault.rename_tag(&old_tag, &new_tag, false).map_err(map_err)?;
        ctx.index.sync(&ctx.vault).map_err(map_err)?;
        Ok(report)
    })
}

#[tauri::command]
fn list_templates(state: State<'_, AppState>) -> Result<Vec<gph_core::TemplateInfo>, String> {
    with_ctx(&state, |ctx| {
        gph_core::list_templates(&ctx.vault).map_err(map_err)
    })
}

#[tauri::command]
fn render_template_for_note(
    template_ref: String,
    title: String,
    state: State<'_, AppState>,
) -> Result<String, String> {
    with_ctx(&state, |ctx| {
        gph_core::load_and_render_template(&ctx.vault, &template_ref, &title).map_err(map_err)
    })
}

#[tauri::command]
fn get_frontmatter_properties(
    note_path: String,
    state: State<'_, AppState>,
) -> Result<Vec<gph_core::FrontmatterProperty>, String> {
    with_ctx(&state, |ctx| {
        let raw = ctx.vault.read_note(&note_path).map_err(map_err)?;
        Ok(gph_core::parse_frontmatter_properties(&raw).0)
    })
}

#[tauri::command]
fn set_frontmatter_property(
    note_path: String,
    key: String,
    value: String,
    state: State<'_, AppState>,
) -> Result<String, String> {
    with_ctx(&state, |ctx| {
        let raw = ctx.vault.read_note(&note_path).map_err(map_err)?;
        let updated = gph_core::set_frontmatter_property(&raw, &key, &value);
        ctx.vault.write_note(&note_path, &updated).map_err(map_err)?;
        ctx.index.refresh_note(&ctx.vault, &note_path).map_err(map_err)?;
        Ok(updated)
    })
}

fn base64_encode(bytes: &[u8]) -> String {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity((bytes.len() + 2) / 3 * 4);
    for chunk in bytes.chunks(3) {
        let b0 = chunk[0] as u32;
        let b1 = if chunk.len() > 1 { chunk[1] as u32 } else { 0 };
        let b2 = if chunk.len() > 2 { chunk[2] as u32 } else { 0 };
        let n = (b0 << 16) | (b1 << 8) | b2;
        out.push(TABLE[((n >> 18) & 63) as usize] as char);
        out.push(TABLE[((n >> 12) & 63) as usize] as char);
        out.push(if chunk.len() > 1 {
            TABLE[((n >> 6) & 63) as usize] as char
        } else {
            '='
        });
        out.push(if chunk.len() > 2 {
            TABLE[(n & 63) as usize] as char
        } else {
            '='
        });
    }
    out
}

#[tauri::command]
fn read_image_data_url(
    note_path: String,
    target: String,
    state: State<'_, AppState>,
) -> Result<Option<String>, String> {
    with_ctx(&state, |ctx| {
        let Some(abs) = gph_core::resolve_embed_path(&ctx.vault, &note_path, &target) else {
            return Ok(None);
        };
        let bytes = std::fs::read(&abs).map_err(map_err)?;
        let mime = match abs
            .extension()
            .and_then(|e| e.to_str())
            .map(|s| s.to_ascii_lowercase())
            .as_deref()
        {
            Some("jpg" | "jpeg") => "image/jpeg",
            Some("gif") => "image/gif",
            Some("webp") => "image/webp",
            Some("svg") => "image/svg+xml",
            Some("bmp") => "image/bmp",
            _ => "image/png",
        };
        Ok(Some(format!("data:{mime};base64,{}", base64_encode(&bytes))))
    })
}

#[tauri::command]
fn save_attachment(
    bytes: Vec<u8>,
    filename: String,
    state: State<'_, AppState>,
) -> Result<String, String> {
    with_ctx(&state, |ctx| {
        ctx.vault
            .save_attachment(&bytes, &filename)
            .map_err(map_err)
    })
}

#[tauri::command]
fn list_canvases(state: State<'_, AppState>) -> Result<Vec<gph_core::NoteFile>, String> {
    with_ctx(&state, |ctx| ctx.vault.scan_canvases().map_err(map_err))
}

#[tauri::command]
fn read_canvas_svg(
    path: String,
    dark: bool,
    state: State<'_, AppState>,
) -> Result<String, String> {
    with_ctx(&state, |ctx| {
        let raw = ctx.vault.read_note(&path).map_err(map_err)?;
        let canvas = gph_core::CanvasFile::from_json(&raw).map_err(map_err)?;
        let (bg, card, border, text, accent, muted) = if dark {
            ("#141417", "#1e1e22", "#8b5cf6", "#e8e8ee", "#a78bfa", "#8e8e9e")
        } else {
            ("#f5f5f7", "#ffffff", "#6d28d9", "#1c1c24", "#6d28d9", "#626273")
        };
        Ok(gph_core::render_canvas_svg(
            &canvas, bg, card, border, text, accent, muted,
        ))
    })
}

#[tauri::command]
fn get_graph(
    center: Option<String>,
    depth: Option<usize>,
    include_orphans: Option<bool>,
    state: State<'_, AppState>,
) -> Result<gph_core::GraphSnapshot, String> {
    with_ctx(&state, |ctx| {
        ctx.index
            .graph_snapshot(
                center.as_deref(),
                depth.unwrap_or(2),
                include_orphans.unwrap_or(true),
            )
            .map_err(map_err)
    })
}

#[tauri::command]
fn resolve_embed(
    note_path: String,
    target: String,
    heading: Option<String>,
    state: State<'_, AppState>,
) -> Result<Option<String>, String> {
    with_ctx(&state, |ctx| {
        let mut visited = std::collections::HashSet::new();
        Ok(gph_core::resolve_transclusion(
            &ctx.vault,
            &note_path,
            &target,
            heading.as_deref(),
            &mut visited,
            4,
        ))
    })
}

#[tauri::command]
fn remove_frontmatter_property(
    note_path: String,
    key: String,
    state: State<'_, AppState>,
) -> Result<String, String> {
    with_ctx(&state, |ctx| {
        let raw = ctx.vault.read_note(&note_path).map_err(map_err)?;
        let updated = gph_core::remove_frontmatter_property(&raw, &key);
        ctx.vault.write_note(&note_path, &updated).map_err(map_err)?;
        ctx.index.refresh_note(&ctx.vault, &note_path).map_err(map_err)?;
        Ok(updated)
    })
}

#[tauri::command]
fn save_theme_preset(
    name: String,
    config: ThemeConfig,
    state: State<'_, AppState>,
) -> Result<String, String> {
    with_ctx(&state, |ctx| {
        let path = config
            .save_as_preset(ctx.vault.root(), &name)
            .map_err(map_err)?;
        Ok(path.to_string_lossy().into_owned())
    })
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
#[tauri::command]
fn ai_status() -> Result<gph_core::ai::AiStatus, String> {
    let cfg = gph_core::ai::AiConfig::load_global();
    Ok(cfg.status())
}

#[tauri::command]
fn ai_set_provider(
    provider: String,
    cache_enabled: Option<bool>,
    ollama_base_url: Option<String>,
) -> Result<gph_core::ai::AiStatus, String> {
    let mut cfg = gph_core::ai::AiConfig::load_global();
    cfg.default_provider = match provider.to_ascii_lowercase().as_str() {
        "gemini" => gph_core::ai::AiProviderKind::Gemini,
        "ollama" => gph_core::ai::AiProviderKind::Ollama,
        _ => gph_core::ai::AiProviderKind::None,
    };
    if let Some(c) = cache_enabled {
        cfg.cache_enabled = c;
    }
    if let Some(u) = ollama_base_url {
        let trimmed = u.trim();
        if !trimmed.is_empty() {
            cfg.ollama_base_url = trimmed.to_string();
        }
    }
    cfg.save_global().map_err(|e| e.to_string())?;
    Ok(cfg.status())
}

#[tauri::command]
fn ai_clear_cache(state: State<'_, AppState>) -> Result<(), String> {
    let guard = state.0.lock().map_err(|e| e.to_string())?;
    let vault = &guard.as_ref().ok_or("No vault open")?.vault;
    let cache_path = vault.meta_dir().join("ai_cache.db");
    if cache_path.exists() {
        let cache = gph_core::ai::AiCache::open(&cache_path).map_err(|e| e.to_string())?;
        cache.clear().map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
fn ai_proofread_note(
    note: String,
    state: State<'_, AppState>,
) -> Result<gph_core::ai::writing::ProofreadResult, String> {
    let (vault_root, markdown, cfg_ignored) = {
        let guard = state.0.lock().map_err(|e| e.to_string())?;
        let ctx = guard.as_ref().ok_or("No vault open")?;
        let md = ctx.vault.read_note(&note).map_err(|e| e.to_string())?;
        (
            ctx.vault.root().to_path_buf(),
            md,
            ctx.vault.config().ignored_dirs.clone(),
        )
    };
    let ai_cfg = gph_core::ai::AiConfig::load_global();
    let privacy = gph_core::ai::ContextGuard::new(cfg_ignored, ai_cfg.ai_ignore.clone());
    if !privacy.is_allowed(&note, &markdown) {
        return Err("Note is excluded from AI by privacy rules (ai: false or ai_ignore).".to_string());
    }
    let (provider, model) =
        gph_core::ai::build_provider(&ai_cfg, gph_core::ai::AiTask::Proofread)
            .map_err(|e| e.to_string())?;
    let style = gph_core::ai::writing::load_style_guide(&vault_root);
    gph_core::ai::writing::proofread_text(provider.as_ref(), &model, &markdown, style.as_deref())
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn ai_verify_note(
    note: String,
    enable_grounding: Option<bool>,
    state: State<'_, AppState>,
) -> Result<gph_core::ai::verify::VerifyResult, String> {
    let (markdown, cfg_ignored) = {
        let guard = state.0.lock().map_err(|e| e.to_string())?;
        let ctx = guard.as_ref().ok_or("No vault open")?;
        let md = ctx.vault.read_note(&note).map_err(|e| e.to_string())?;
        (md, ctx.vault.config().ignored_dirs.clone())
    };
    let ai_cfg = gph_core::ai::AiConfig::load_global();
    let privacy = gph_core::ai::ContextGuard::new(cfg_ignored, ai_cfg.ai_ignore.clone());
    if !privacy.is_allowed(&note, &markdown) {
        return Err("Note is excluded from AI by privacy rules (ai: false or ai_ignore).".to_string());
    }
    let (provider, model) =
        gph_core::ai::build_provider(&ai_cfg, gph_core::ai::AiTask::FactCheck)
            .map_err(|e| e.to_string())?;
    let use_web = enable_grounding.unwrap_or(ai_cfg.grounding_default);
    gph_core::ai::verify::verify_note(provider.as_ref(), &model, &markdown, None, use_web)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn ai_generate_mermaid(
    idea: String,
    dialect: Option<String>,
) -> Result<String, String> {
    let ai_cfg = gph_core::ai::AiConfig::load_global();
    let (provider, model) =
        gph_core::ai::build_provider(&ai_cfg, gph_core::ai::AiTask::Mermaid)
            .map_err(|e| e.to_string())?;
    let target = match dialect.as_deref().unwrap_or("full") {
        "flowchart" => gph_core::ai::mermaid::MermaidDialect::FlowchartOnly,
        _ => gph_core::ai::mermaid::MermaidDialect::Full,
    };
    gph_core::ai::mermaid::generate_mermaid(provider.as_ref(), &model, &idea, target)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn ai_ask_vault(
    question: String,
    limit: Option<usize>,
    state: State<'_, AppState>,
) -> Result<gph_core::ai::rag::RagAnswer, String> {
    let ai_cfg = gph_core::ai::AiConfig::load_global();
    let (provider, model) =
        gph_core::ai::build_provider(&ai_cfg, gph_core::ai::AiTask::Chat)
            .map_err(|e| e.to_string())?;
    let guard = state.0.lock().map_err(|e| e.to_string())?;
    let ctx = guard.as_ref().ok_or("No vault open")?;
    let privacy = gph_core::ai::ContextGuard::new(
        ctx.vault.config().ignored_dirs.clone(),
        ai_cfg.ai_ignore.clone(),
    );
    gph_core::ai::rag::ask_vault(
        provider.as_ref(),
        &model,
        &ctx.index,
        &ctx.vault,
        &privacy,
        &question,
        limit.unwrap_or(5),
    )
    .map_err(|e| e.to_string())
}

#[tauri::command]
fn ai_digest(days: Option<usize>, state: State<'_, AppState>) -> Result<String, String> {
    let ai_cfg = gph_core::ai::AiConfig::load_global();
    let (provider, model) =
        gph_core::ai::build_provider(&ai_cfg, gph_core::ai::AiTask::Summarize)
            .map_err(|e| e.to_string())?;
    let guard = state.0.lock().map_err(|e| e.to_string())?;
    let ctx = guard.as_ref().ok_or("No vault open")?;
    let privacy = gph_core::ai::ContextGuard::new(
        ctx.vault.config().ignored_dirs.clone(),
        ai_cfg.ai_ignore.clone(),
    );
    gph_core::ai::synthesis::build_digest(
        provider.as_ref(),
        &model,
        &ctx.vault,
        &privacy,
        days.unwrap_or(7),
    )
    .map_err(|e| e.to_string())
}

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(AppState::default())
        .invoke_handler(tauri::generate_handler![
            open_vault,
            init_vault,
            get_vault_info,
            list_notes,
            read_note,
            save_note,
            create_note,
            create_note_in,
            rename_note,
            delete_note,
            open_daily_note,
            search_notes,
            get_links,
            get_unlinked_mentions,
            linkify_unlinked_mention,
            get_outline,
            get_bookmarks,
            toggle_bookmark,
            rename_tag,
            list_templates,
            render_template_for_note,
            get_frontmatter_properties,
            set_frontmatter_property,
            remove_frontmatter_property,
            save_attachment,
            read_image_data_url,
            resolve_embed,
            get_graph,
            list_canvases,
            read_canvas_svg,
            list_tags,
            get_theme,
            save_theme,
            list_theme_presets,
            apply_theme_preset,
            save_theme_preset,
            ai_status,
            ai_set_provider,
            ai_clear_cache,
            ai_proofread_note,
            ai_verify_note,
            ai_generate_mermaid,
            ai_ask_vault,
            ai_digest,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Graphene Tauri application");
}
