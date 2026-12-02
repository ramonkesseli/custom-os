-- ==============================================================================
-- Custom OS — Hyprland Lua Config (Hyprland 0.56+ · Material-3 Dark Mode)
-- ==============================================================================

local ok_colors, colors = pcall(require, "colors")
if not ok_colors then
    colors = {
        primary = "rgb(b5c4ff)",
        tertiary = "rgb(e2bbdb)",
        surface = "rgb(121318)",
        outline_variant = "rgb(45464f)",
    }
end

-- Optionale VM-Overrides (werden von install.sh gesetzt)
pcall(require, "vm_overrides")

-- --- Monitore (1 oder 2 Monitore, automatisch erkannt) ---
hl.monitor({
    output = "",
    mode = "preferred",
    position = "auto",
    scale = 1,
})

-- --- Umgebungsvariablen (Wayland-First) ---
hl.env("XDG_CURRENT_DESKTOP", "Hyprland")
hl.env("XDG_SESSION_TYPE", "wayland")
hl.env("XDG_SESSION_DESKTOP", "Hyprland")
hl.env("GDK_BACKEND", "wayland,x11,*")
hl.env("QT_QPA_PLATFORM", "wayland;xcb")
hl.env("QT_WAYLAND_DISABLE_WINDOWDECORATION", "1")
hl.env("MOZ_ENABLE_WAYLAND", "1")
hl.env("ELECTRON_OZONE_PLATFORM_HINT", "auto")
hl.env("XCURSOR_SIZE", "24")
hl.env("HYPRCURSOR_SIZE", "24")

-- --- Look & Feel (Material-3 Dark Mode) ---
hl.config({
    general = {
        gaps_in = 6,
        gaps_out = 12,
        border_size = 2,
        col = {
            active_border = { colors = { colors.primary, colors.tertiary }, angle = 45 },
            inactive_border = colors.outline_variant,
        },
        resize_on_border = true,
        allow_tearing = false,
        layout = "dwindle",
    },
    decoration = {
        rounding = 16,
        rounding_power = 2,
        active_opacity = 1.0,
        inactive_opacity = 0.96,
        shadow = {
            enabled = true,
            range = 20,
            render_power = 3,
            color = 0x770d0e12,
        },
        blur = {
            enabled = true,
            size = 8,
            passes = 3,
            vibrancy = 0.16,
        },
    },
    animations = {
        enabled = true,
    },
    dwindle = {
        preserve_split = true,
    },
    misc = {
        force_default_wallpaper = 0,
        disable_hyprland_logo = true,
        disable_splash_rendering = true,
    },
    xwayland = {
        force_zero_scaling = true,
    },
    input = {
        kb_layout = "ch",
        kb_variant = "de",
        follow_mouse = 1,
        sensitivity = 0,
        touchpad = {
            natural_scroll = true,
            tap_to_click = true,
            disable_while_typing = true,
        },
    },
})

-- --- Material-3 Emphasized Animationen ---
hl.curve("m3Emphasized", { type = "bezier", points = { { 0.2, 0.0 }, { 0.0, 1.0 } } })
hl.curve("m3Overshoot", { type = "bezier", points = { { 0.05, 0.9 }, { 0.1, 1.05 } } })
hl.curve("m3Spring", { type = "spring", mass = 1, stiffness = 240, damping = 24 })

hl.animation({ leaf = "global", enabled = true, speed = 6, bezier = "m3Emphasized" })
hl.animation({ leaf = "windows", enabled = true, speed = 5, spring = "m3Spring" })
hl.animation({ leaf = "windowsIn", enabled = true, speed = 4.5, spring = "m3Spring", style = "popin 88%" })
hl.animation({ leaf = "windowsOut", enabled = true, speed = 3.5, bezier = "m3Emphasized", style = "popin 90%" })
hl.animation({ leaf = "layers", enabled = true, speed = 4, bezier = "m3Emphasized", style = "popin 92%" })
hl.animation({ leaf = "workspaces", enabled = true, speed = 4.5, bezier = "m3Emphasized", style = "slide" })

-- --- Touchpad 3-Finger-Geste (Laptop, begrenzt auf Workspaces 1–4) ---
hl.config({
    gestures = {
        workspace_swipe_create_new = false,
    },
})

for i = 1, 4 do
    hl.workspace_rule({ workspace = i, persistent = true })
end

hl.gesture({
    fingers = 3,
    direction = "horizontal",
    action = "workspace",
})

-- --- Autostart (wird nur einmal beim Session-Start ausgeführt) ---
hl.on("hyprland.start", function()
    hl.exec_cmd("hyprlock")
    hl.exec_cmd("/usr/lib/polkit-gnome/polkit-gnome-authentication-agent-1")
    hl.exec_cmd("hypridle")
    hl.exec_cmd("wl-paste --type text --watch cliphist store")
    hl.exec_cmd("wl-paste --type image --watch cliphist store")
    hl.exec_cmd("ags run ~/.config/ags/app.ts")
    hl.exec_cmd("bash -c 'sleep 1 && ~/.local/bin/custom-os-wallpaper --random'")
    hl.exec_cmd("bash -c 'sleep 4; if [ -x /opt/teams-for-linux/teams-for-linux ]; then /opt/teams-for-linux/teams-for-linux --window.minimized --enable-features=UseOzonePlatform --ozone-platform=wayland; elif command -v teams-for-linux >/dev/null; then teams-for-linux --window.minimized --enable-features=UseOzonePlatform --ozone-platform=wayland; fi'")
    hl.exec_cmd("bash -c 'command -v ydotoold >/dev/null && ! pgrep -x ydotoold >/dev/null && ydotoold'")
end)

-- --- Keybindings ---
local mod = "SUPER"

-- Kern-Shortcuts (Super allein tippen ODER Super + Space öffnet Suche & Gemini)
hl.bind("Super_L", hl.dsp.exec_cmd("ags request toggle-launcher"), { release = true })
hl.bind("Super_R", hl.dsp.exec_cmd("ags request toggle-launcher"), { release = true })
hl.bind(mod .. " + space", hl.dsp.exec_cmd("ags request toggle-launcher"))
hl.bind(mod .. " + SHIFT + space", hl.dsp.exec_cmd("ags request toggle-launcher-clipboard"))
hl.bind(mod .. " + Return", hl.dsp.exec_cmd("ghostty"))
hl.bind(mod .. " + A", hl.dsp.exec_cmd("antigravity"))
hl.bind(mod .. " + E", hl.dsp.exec_cmd("nautilus"))
hl.bind(mod .. " + B", hl.dsp.exec_cmd("google-chrome-stable --ozone-platform=wayland"))
hl.bind(mod .. " + Q", hl.dsp.window.close())
hl.bind(mod .. " + F", hl.dsp.window.fullscreen({ mode = 0 }))
hl.bind(mod .. " + T", hl.dsp.window.float({ action = "toggle" }))
hl.bind(mod .. " + L", hl.dsp.exec_cmd("hyprlock"))
hl.bind(mod .. " + M", hl.dsp.exec_cmd("hyprctl dispatch exit"))

-- Zusatz-Features
hl.bind(mod .. " + W", hl.dsp.exec_cmd("~/.local/bin/custom-os-wallpaper --random"))
hl.bind(mod .. " + D", hl.dsp.exec_cmd("ags request toggle-focus"))
hl.bind(mod .. " + H", hl.dsp.exec_cmd("ags request toggle-help"))
hl.bind(mod .. " + I", hl.dsp.exec_cmd("ags request toggle-settings"))
hl.bind(mod .. " + P", hl.dsp.exec_cmd('bash -c \'pgrep -x scrcpy && pkill -x scrcpy || scrcpy --stay-awake --window-title "Android Screen"\''))
hl.bind(mod .. " + V", hl.dsp.exec_cmd("ags request toggle-launcher-cliphist"))
hl.bind(mod .. " + SHIFT + S", hl.dsp.exec_cmd("~/.local/bin/custom-os-capture screenshot"))
hl.bind(mod .. " + SHIFT + A", hl.dsp.exec_cmd("~/.local/bin/custom-os-capture gemini"))
hl.bind(mod .. " + SHIFT + G", hl.dsp.exec_cmd("~/.local/bin/custom-os-agent"))
hl.bind(mod .. " + SHIFT + R", hl.dsp.exec_cmd("~/.local/bin/custom-os-capture record"))

-- Desktop / Workspace wechseln mit Super + Pfeil links/rechts (begrenzt auf 1–4)
local function stepWorkspace(delta, moveWindow)
    local ws = hl.get_active_workspace()
    local cur = (ws and ws.id) or 1
    local target = math.max(1, math.min(4, cur + delta))
    if target == cur then
        return
    end
    if moveWindow then
        hl.dispatch(hl.dsp.window.move({ workspace = target }))
    else
        hl.dispatch(hl.dsp.focus({ workspace = target }))
    end
end

hl.bind(mod .. " + left", function() stepWorkspace(-1, false) end)
hl.bind(mod .. " + right", function() stepWorkspace(1, false) end)
hl.bind(mod .. " + SHIFT + left", function() stepWorkspace(-1, true) end)
hl.bind(mod .. " + SHIFT + right", function() stepWorkspace(1, true) end)

-- Fensterfokus mit Super + Alt + Pfeiltasten (und Super + hoch/runter)
hl.bind(mod .. " + ALT + left", hl.dsp.focus({ direction = "left" }))
hl.bind(mod .. " + ALT + right", hl.dsp.focus({ direction = "right" }))
hl.bind(mod .. " + up", hl.dsp.focus({ direction = "up" }))
hl.bind(mod .. " + down", hl.dsp.focus({ direction = "down" }))

-- Workspaces 1–5 (1: Coding, 2: Browser, 3: Server, 4: Medien, 5+)
for i = 1, 5 do
    hl.bind(mod .. " + " .. i, hl.dsp.focus({ workspace = i }))
    hl.bind(mod .. " + SHIFT + " .. i, hl.dsp.window.move({ workspace = i }))
end

-- Maus: Fenster verschieben & skalieren
hl.bind(mod .. " + mouse:272", hl.dsp.window.drag(), { mouse = true })
hl.bind(mod .. " + mouse:273", hl.dsp.window.resize(), { mouse = true })

-- Laptop-Funktionstasten (Audio & Helligkeit + Material-3 OSD)
hl.bind("XF86AudioRaiseVolume", hl.dsp.exec_cmd("bash -c 'pamixer -i 5 && ags request osd-volume'"), { locked = true, repeating = true })
hl.bind("XF86AudioLowerVolume", hl.dsp.exec_cmd("bash -c 'pamixer -d 5 && ags request osd-volume'"), { locked = true, repeating = true })
hl.bind("XF86AudioMute", hl.dsp.exec_cmd("bash -c 'pamixer -t && ags request osd-volume'"), { locked = true })
hl.bind("XF86MonBrightnessUp", hl.dsp.exec_cmd("bash -c 'brightnessctl set 5%+ && ags request osd-brightness'"), { locked = true, repeating = true })
hl.bind("XF86MonBrightnessDown", hl.dsp.exec_cmd("bash -c 'brightnessctl set 5%- && ags request osd-brightness'"), { locked = true, repeating = true })
hl.bind("XF86AudioPlay", hl.dsp.exec_cmd("playerctl play-pause"), { locked = true })
hl.bind("XF86AudioNext", hl.dsp.exec_cmd("playerctl next"), { locked = true })
hl.bind("XF86AudioPrev", hl.dsp.exec_cmd("playerctl previous"), { locked = true })

-- Laptop-Deckel zuklappen -> sofort in den Material-3 Lockscreen (hyprlock)
hl.bind("switch:on:Lid Switch", hl.dsp.exec_cmd("pidof hyprlock || hyprlock"), { locked = true })
