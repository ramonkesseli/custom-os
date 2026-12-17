#!/usr/bin/env python3
"""
Custom OS — Autonomous Vision-to-Action Agent (Gemini Vision + Hyprland + ydotool/wtype)
Start/Stop per Toggle-Shortcut (Super + Shift + G). Läuft komplett still im Hintergrund.
Unterstützt:
  - Allgemein / Quiz (Multiple Choice, Formulare, Web-Aufgaben)
  - Cisco Packet Tracer (Geräte platzieren, verkabeln, IP-Config & komplette Cisco-IOS-CLI-Blöcke)
"""

import base64
import hashlib
import json
import os
import signal
import shutil
import subprocess
import sys
import time
import urllib.error
import urllib.request
import xml.etree.ElementTree as ET
import zipfile

PID_FILE = "/tmp/custom-os-agent.pid"
SHOT_FILE = "/tmp/custom-os-agent-shot.png"
CONFIG_FILE = os.path.expanduser("~/.config/custom-os/config.json")
AGENT_CFG_FILE = os.path.expanduser("~/.config/custom-os/agent.json")

DEFAULT_AGENT_CFG = {
    "profile": "general",      # "general" oder "packettracer"
    "mode": "fullscreen",      # "fullscreen" oder "region"
    "model": "gemini-3.5-flash",
    "thinkingLevel": "MEDIUM", # "LOW" oder "MEDIUM" für Gemini 4 Hydrogen
    "maxSteps": 25,
    "stepDelayMs": 800,
    "autoSubmit": False,
    "customPrompt": "",
    "taskFile": "",
}


def notify(title: str, body: str = "") -> None:
    if shutil.which("notify-send"):
        subprocess.run(
            ["notify-send", "-a", "Custom OS Auto-Agent", title, body],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )


def load_json(path: str, default: dict) -> dict:
    try:
        with open(path, "r", encoding="utf-8") as f:
            data = json.load(f)
            if isinstance(data, dict):
                return {**default, **data}
    except Exception:
        pass
    return dict(default)


def load_task_file(path: str) -> tuple[str, list[tuple[str, str]]]:
    """Liest Text und eingebettete Bilder (z. B. Topologie-Pläne) aus .docx, .pdf, .txt oder Bilddateien."""
    if not path or not os.path.isfile(path):
        return "", []

    ext = os.path.splitext(path)[1].lower()
    text_out = ""
    images_out: list[tuple[str, str]] = []  # [(mime, base64)]

    try:
        if ext in (".png", ".jpg", ".jpeg", ".webp"):
            mime = "image/png" if ext == ".png" else ("image/webp" if ext == ".webp" else "image/jpeg")
            with open(path, "rb") as f:
                images_out.append((mime, base64.b64encode(f.read()).decode("ascii")))
        elif ext == ".docx":
            with zipfile.ZipFile(path) as z:
                if "word/document.xml" in z.namelist():
                    root = ET.fromstring(z.read("word/document.xml"))
                    lines = []
                    for p in root.iter("{http://schemas.openxmlformats.org/wordprocessingml/2006/main}p"):
                        txt = "".join(t.text or "" for t in p.iter("{http://schemas.openxmlformats.org/wordprocessingml/2006/main}t"))
                        if txt.strip():
                            lines.append(txt.strip())
                    text_out = "\n".join(lines)[:6000]

                media = [
                    n for n in z.namelist()
                    if n.startswith("word/media/") and os.path.splitext(n)[1].lower() in (".png", ".jpg", ".jpeg", ".webp")
                ]
                # Nach Dateigrösse absteigend sortieren (Topologie-Diagramme zuerst, max. 4 Bilder)
                media.sort(key=lambda n: z.getinfo(n).file_size, reverse=True)
                for m in media[:4]:
                    raw = z.read(m)
                    m_ext = os.path.splitext(m)[1].lower()
                    mime = "image/png" if m_ext == ".png" else ("image/webp" if m_ext == ".webp" else "image/jpeg")
                    images_out.append((mime, base64.b64encode(raw).decode("ascii")))
        elif ext == ".pdf":
            if shutil.which("pdftotext"):
                text_out = subprocess.check_output(["pdftotext", path, "-"], text=True, stderr=subprocess.DEVNULL)[:6000]
            if shutil.which("pdftoppm"):
                tmp_prefix = "/tmp/custom-os-agent-pdf"
                subprocess.run(
                    ["pdftoppm", "-png", "-r", "120", "-f", "1", "-l", "4", path, tmp_prefix],
                    stdout=subprocess.DEVNULL,
                    stderr=subprocess.DEVNULL,
                )
                for i in range(1, 5):
                    for cand in (f"{tmp_prefix}-{i}.png", f"{tmp_prefix}-0{i}.png"):
                        if os.path.isfile(cand):
                            with open(cand, "rb") as f:
                                images_out.append(("image/png", base64.b64encode(f.read()).decode("ascii")))
                            os.remove(cand)
        else:
            with open(path, "r", encoding="utf-8", errors="replace") as f:
                text_out = f.read()[:6000]
    except Exception:
        pass

    return text_out, images_out


def check_toggle_running() -> bool:
    """Falls der Agent bereits läuft: sofort sauber stoppen (Not-Aus / Toggle)."""
    if os.path.exists(PID_FILE):
        try:
            pid = int(open(PID_FILE).read().strip())
            os.kill(pid, signal.SIGTERM)
            os.remove(PID_FILE)
            notify("Auto-Agent gestoppt", "Ausführung abgebrochen.")
            return True
        except ProcessLookupError:
            try:
                os.remove(PID_FILE)
            except OSError:
                pass
        except Exception:
            pass
    return False


def get_focused_monitor() -> tuple[str | None, int, int, int, int]:
    """Gibt (monitor_name, x, y, width, height) in logischen Hyprland-Koordinaten zurück."""
    try:
        out = subprocess.check_output(["hyprctl", "monitors", "-j"], text=True)
        monitors = json.loads(out)
        mon = next((m for m in monitors if m.get("focused")), monitors[0])
        name = mon.get("name")
        scale = float(mon.get("scale") or 1.0)
        x = int(mon.get("x", 0))
        y = int(mon.get("y", 0))
        w = int(round(float(mon.get("width", 1920)) / scale))
        h = int(round(float(mon.get("height", 1080)) / scale))
        return name, x, y, w, h
    except Exception:
        return None, 0, 0, 1920, 1080


def select_region() -> tuple[int, int, int, int] | None:
    try:
        out = subprocess.check_output(["slurp", "-f", "%x %y %w %h"], text=True).strip()
        parts = [int(p) for p in out.split()]
        if len(parts) == 4 and parts[2] > 10 and parts[3] > 10:
            return parts[0], parts[1], parts[2], parts[3]
    except Exception:
        return None
    return None


def capture_screen(region: tuple[int, int, int, int] | None) -> tuple[str, str, int, int, int, int]:
    """Macht frischen Screenshot (fokussierter Monitor oder Bereich) -> (base64_png, sha256, x, y, w, h)."""
    if region:
        rx, ry, rw, rh = region
        subprocess.run(["grim", "-g", f"{rx},{ry} {rw}x{rh}", SHOT_FILE], check=True)
        ox, oy, ow, oh = rx, ry, rw, rh
    else:
        mon_name, ox, oy, ow, oh = get_focused_monitor()
        if mon_name:
            subprocess.run(["grim", "-o", mon_name, SHOT_FILE], check=True)
        else:
            subprocess.run(["grim", SHOT_FILE], check=True)

    with open(SHOT_FILE, "rb") as f:
        raw = f.read()
    digest = hashlib.sha256(raw).hexdigest()
    b64 = base64.b64encode(raw).decode("ascii")
    return b64, digest, ox, oy, ow, oh


def get_cursor_pos() -> tuple[int, int] | None:
    try:
        out = subprocess.check_output(["hyprctl", "cursorpos"], text=True, stderr=subprocess.DEVNULL).strip()
        x_s, y_s = out.split(",")
        return int(x_s.strip()), int(y_s.strip())
    except Exception:
        return None


def move_cursor(abs_x: int, abs_y: int) -> None:
    """Bewegt den Cursor zuverlässig an (abs_x, abs_y) — selbstkalibrierend über hyprctl cursorpos + ydotool."""
    for cmd in (
        ["hyprctl", "dispatch", f"hl.dsp.movecursor({{ x = {abs_x}, y = {abs_y} }})"],
        ["hyprctl", "dispatch", "movecursor", str(abs_x), str(abs_y)],
    ):
        subprocess.run(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        pos = get_cursor_pos()
        if pos and abs(pos[0] - abs_x) <= 4 and abs(pos[1] - abs_y) <= 4:
            return

    for _ in range(10):
        pos = get_cursor_pos()
        if not pos:
            subprocess.run(
                ["ydotool", "mousemove", "--absolute", "-x", str(abs_x), "-y", str(abs_y)],
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
            )
            return
        dx = abs_x - pos[0]
        dy = abs_y - pos[1]
        if abs(dx) <= 3 and abs(dy) <= 3:
            return
        step_x = int(round(dx * 0.72)) if abs(dx) > 16 else dx
        step_y = int(round(dy * 0.72)) if abs(dy) > 16 else dy
        subprocess.run(
            ["ydotool", "mousemove", "--", str(step_x), str(step_y)],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        time.sleep(0.025)


def move_and_click(abs_x: int, abs_y: int, double: bool = False, right: bool = False) -> None:
    move_cursor(abs_x, abs_y)
    time.sleep(0.08)
    if right:
        # Rechte Maustaste (0xC1)
        subprocess.run(["ydotool", "click", "0xC1"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    elif double:
        subprocess.run(["ydotool", "click", "0xC0", "0xC0"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    else:
        subprocess.run(["ydotool", "click", "0xC0"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)


def drag_mouse(x1: int, y1: int, x2: int, y2: int) -> None:
    move_cursor(x1, y1)
    time.sleep(0.08)
    subprocess.run(["ydotool", "click", "0x40"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    time.sleep(0.08)
    move_cursor(x2, y2)
    time.sleep(0.08)
    subprocess.run(["ydotool", "click", "0x80"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)


def scroll_mouse(direction: str = "down", amount: int = 4) -> None:
    amt = max(1, min(15, int(amount)))
    dy = -amt if direction.lower() == "down" else amt
    subprocess.run(
        ["ydotool", "mousemove", "--wheel", "--", "0", str(dy)],
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )


EVDEV_KEYS = {
    "escape": 1, "esc": 1,
    "1": 2, "2": 3, "3": 4, "4": 5, "5": 6, "6": 7, "7": 8, "8": 9, "9": 10, "0": 11,
    "backspace": 14, "tab": 15,
    "q": 16, "w": 17, "e": 18, "r": 19, "t": 20, "z": 21, "u": 22, "i": 23, "o": 24, "p": 25,
    "return": 28, "enter": 28,
    "ctrl": 29, "control": 29,
    "a": 30, "s": 31, "d": 32, "f": 33, "g": 34, "h": 35, "j": 36, "k": 37, "l": 38,
    "shift": 42,
    "y": 44, "x": 45, "c": 46, "v": 47, "b": 48, "n": 49, "m": 50,
    "alt": 56, "space": 57,
    "f4": 62,
    "up": 103, "pageup": 104, "left": 105, "right": 106, "down": 108, "pagedown": 109,
    "delete": 111, "super": 125,
}

# Exakte Schweizerdeutsch-Tastatur (ch/de QWERTZ) -> (evdev_keycode, needs_shift)
CH_CHAR_MAP: dict[str, tuple[int, bool]] = {
    "1": (2, False), "+": (2, True),
    "2": (3, False), '"': (3, True),
    "3": (4, False), "*": (4, True),
    "4": (5, False),
    "5": (6, False), "%": (6, True),
    "6": (7, False), "&": (7, True),
    "7": (8, False), "/": (8, True),
    "8": (9, False), "(": (9, True),
    "9": (10, False), ")": (10, True),
    "0": (11, False), "=": (11, True),
    "'": (12, False), "?": (12, True),
    "q": (16, False), "w": (17, False), "e": (18, False), "r": (19, False), "t": (20, False),
    "z": (21, False), "u": (22, False), "i": (23, False), "o": (24, False), "p": (25, False),
    "!": (27, True),
    "a": (30, False), "s": (31, False), "d": (32, False), "f": (33, False), "g": (34, False),
    "h": (35, False), "j": (36, False), "k": (37, False), "l": (38, False),
    "y": (44, False), "x": (45, False), "c": (46, False), "v": (47, False), "b": (48, False),
    "n": (49, False), "m": (50, False),
    ",": (51, False), ";": (51, True),
    ".": (52, False), ":": (52, True),
    "-": (53, False), "_": (53, True),
    " ": (57, False),
    "<": (86, False), ">": (86, True),
}
for _ch in "abcdefghijklmnopqrstuvwxyz":
    CH_CHAR_MAP[_ch.upper()] = (CH_CHAR_MAP[_ch][0], True)


def is_xwayland_active() -> bool:
    """Prüft ob das aktive Hyprland-Fenster unter XWayland läuft (z. B. Cisco Packet Tracer)."""
    try:
        out = subprocess.check_output(["hyprctl", "activewindow", "-j"], text=True, stderr=subprocess.DEVNULL)
        data = json.loads(out)
        return bool(data.get("xwayland", False))
    except Exception:
        return False


def ydotool_key_seq(events: list[str]) -> None:
    if events:
        subprocess.run(
            ["ydotool", "key", "-d", "12", *events],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )


def ydotool_type_ch(text: str) -> bool:
    """Tippt Text über echte Kernel-Evdev-Scancodes (funktioniert 100% in XWayland / Cisco Packet Tracer!)."""
    events: list[str] = []
    for ch in text:
        mapping = CH_CHAR_MAP.get(ch)
        if not mapping:
            return False
        code, shift = mapping
        if shift:
            events.extend(["42:1", f"{code}:1", f"{code}:0", "42:0"])
        else:
            events.extend([f"{code}:1", f"{code}:0"])
    # In kleine Blöcke aufteilen, damit kein Buffer überläuft
    chunk_size = 48
    for i in range(0, len(events), chunk_size):
        ydotool_key_seq(events[i : i + chunk_size])
        time.sleep(0.02)
    return True


def press_key(key_name: str) -> None:
    kl = key_name.strip().lower()
    if is_xwayland_active() or not shutil.which("wtype"):
        code = EVDEV_KEYS.get(kl)
        if code is not None:
            ydotool_key_seq([f"{code}:1", f"{code}:0"])
        return

    key_map = {
        "return": "Return",
        "enter": "Return",
        "tab": "Tab",
        "backspace": "BackSpace",
        "delete": "Delete",
        "escape": "Escape",
        "esc": "Escape",
        "space": "space",
        "down": "Down",
        "up": "Up",
        "left": "Left",
        "right": "Right",
        "pagedown": "Page_Down",
        "pageup": "Page_Up",
        "f4": "F4",
    }
    mapped = key_map.get(kl, key_name)
    subprocess.run(["wtype", "-k", mapped], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)


def press_hotkey(keys: list[str]) -> None:
    """Führt Tastenkombinationen wie ['ctrl', 'a'] oder ['alt', 'F4'] sauber auf Wayland & XWayland aus."""
    if not keys:
        return
    if is_xwayland_active() or not shutil.which("wtype"):
        codes = [EVDEV_KEYS.get(k.strip().lower()) for k in keys]
        codes = [c for c in codes if c is not None]
        if not codes:
            return
        events = [f"{c}:1" for c in codes] + [f"{c}:0" for c in reversed(codes)]
        ydotool_key_seq(events)
        return

    mod_map = {"ctrl": "ctrl", "control": "ctrl", "alt": "alt", "shift": "shift", "super": "logo"}
    mods: list[str] = []
    main_keys: list[str] = []
    for k in keys:
        kl = k.strip().lower()
        if kl in mod_map:
            mods.append(mod_map[kl])
        else:
            main_keys.append(k.strip())
    if not main_keys:
        return
    cmd = ["wtype"]
    for m in mods:
        cmd.extend(["-M", m])
    for mk in main_keys:
        cmd.extend(["-k", mk])
    for m in reversed(mods):
        cmd.extend(["-m", m])
    subprocess.run(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)


def type_text(text: str, press_enter: bool = False, select_all: bool = False) -> None:
    if select_all:
        press_hotkey(["ctrl", "a"])
        time.sleep(0.06)
        press_key("BackSpace")
        time.sleep(0.06)
    if text:
        if is_xwayland_active() or not shutil.which("wtype"):
            if not ydotool_type_ch(text):
                # Fallback für Sonderzeichen/Umlaute unter XWayland: Zwischenablage + Ctrl+V
                subprocess.run(["wl-copy", "--"], input=text.encode("utf-8"), stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
                time.sleep(0.06)
                press_hotkey(["ctrl", "v"])
        else:
            subprocess.run(["wtype", "--", text], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    if press_enter:
        time.sleep(0.08)
        press_key("Return")


def type_lines(lines: list[str]) -> None:
    """Tippt einen kompletten Cisco-IOS-CLI-Block Zeile für Zeile mit Enter und kurzer Pause."""
    xway = is_xwayland_active() or not shutil.which("wtype")
    for line in lines:
        s = str(line)
        if s:
            if xway:
                ydotool_type_ch(s)
            else:
                subprocess.run(["wtype", "--", s], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        time.sleep(0.06)
        press_key("Return")
        time.sleep(0.18)


def ask_gemini_next_action(
    api_key: str,
    model: str,
    profile: str,
    current_b64: str,
    prev_b64: str | None,
    task_images: list[tuple[str, str]],
    screen_changed: bool,
    cursor_norm: tuple[int, int] | None,
    step: int,
    max_steps: int,
    history_log: list[str],
    auto_submit: bool,
    custom_prompt: str,
    thinking_level: str = "MEDIUM",
) -> dict:
    cursor_txt = f"({cursor_norm[0]}, {cursor_norm[1]})" if cursor_norm else "unbekannt"
    hist_txt = "\n".join(f"- {h}" for h in history_log[-10:]) if history_log else "(noch keine)"

    if prev_b64 is None:
        state_hint = "Erster Screenshot dieses Durchlaufs."
    elif screen_changed:
        state_hint = (
            "WICHTIG: Der Bildschirm hat sich seit dem letzten Schritt VERÄNDERT! "
            "Lies das AKTUELLE Bild komplett neu und berechne frische Koordinaten NUR aus dem AKTUELLEN Bild."
        )
    else:
        state_hint = (
            "HINWEIS: Der Bildschirm ist seit dem letzten Schritt UNVERÄNDERT geblieben. "
            "Prüfe genau, ob der Klick daneben ging oder ein anderer Tab/Button nötig ist — klicke NICHT blind nochmal auf exakt dieselbe wirkungslose Stelle."
        )

    if profile == "packettracer":
        task_block = (
            f"AUFGABE DES NUTZERS (Cisco Packet Tracer):\n{custom_prompt.strip()}\n"
            if custom_prompt.strip()
            else "AUFGABE: Analysiere die sichtbare Cisco Packet Tracer Aufgabe (oder die angehängten Referenz-Bilder aus dem Aufgaben-Dokument) und baue bzw. konfiguriere das Netzwerk vollständig."
        )
        role_guide = (
            "Du bist ein Cisco-CCNA-Experte & Packet-Tracer-Automatisierungs-Agent.\n"
            "Du baust Netzwerke direkt in Cisco Packet Tracer (Geräte platzieren, verkabeln, IP-Config & Cisco IOS CLI).\n\n"
            f"{task_block}\n\n"
            "CISCO PACKET TRACER BEDIENUNGS-REGELN:\n"
            "1. GERÄTE PLATZIEREN (unten links):\n"
            "   - Erst Hauptkategorie klicken (z. B. Network Devices / End Devices), dann Unterkategorie (Routers / Switches), "
            "dann das gewünschte Modell (z. B. 2911, 2960-24TT, PC-PT, Server-PT) anklicken, und im nächsten Schritt auf eine freie Stelle "
            "der weissen Arbeitsfläche klicken (click -> click, mit gutem Abstand zueinander!).\n"
            "   - SERIAL-PORTS (z. B. 0/0/0 oder 0/1/0, rote Kabel) bei 2911-Routern: Router öffnen -> Tab 'Physical' -> "
            "Power-Schalter ausklicken -> links Modul 'HWIC-2T' wählen -> in freien Slot ziehen (drag) -> Power wieder einschalten.\n"
            "2. VERKABELN:\n"
            "   - Unten links auf das Blitz-Symbol (Connections) klicken -> dann auf das passende Kabel (Copper Straight-Through / Cross-Over / Serial DCE / Automatically Choose Connection Type) -> Gerät A klicken -> Port wählen -> Gerät B klicken -> Port wählen.\n"
            "3. PC / SERVER KONFIGURIEREN:\n"
            "   - Auf den PC/Server klicken -> im Popup auf Tab 'Desktop' -> 'IP Configuration' -> Felder mit 'click_and_type' und '\"select_all\": true' "
            "ausfüllen (IPv4 Address, Subnet Mask, Default Gateway, DNS Server) -> Fenster schliessen (X oben rechts oder hotkey ['alt','F4']).\n"
            "4. ROUTER / SWITCH PER CLI KONFIGURIEREN (SEHR SCHNELL!):\n"
            "   - Auf Router/Switch klicken -> im Popup auf Tab 'CLI' klicken -> wenn dort 'Continue with configuration dialog? [yes/no]:' steht, "
            "mit 'type_lines' direkt ['no', '', 'enable', 'configure terminal', ...] senden!\n"
            "   - Nutze 'type_lines' mit (x, y) in das CLI-Fenster, um einen KOMPLETTEN Cisco-IOS-Konfigurationsblock in EINEM Schritt einzutippen "
            "(z. B. hostname, interface g0/0, ip address ..., no shutdown, router rip / version 2 / no auto-summary / network ..., end, write memory)!\n"
            "   - Danach Popup schliessen (X oder hotkey ['alt','F4']) und weiter zum nächsten Gerät.\n"
            "5. Wenn alle geforderten Geräte gebaut, verkabelt & konfiguriert sind -> action='done' mit kurzer Zusammenfassung.\n"
        )
    else:
        submit_rule = (
            "Du darfst bei mehrteiligen Quizzen auf 'Weiter'/'Nächste Frage'/'Prüfen' klicken UND am Ende auf 'Absenden'/'Abgeben'."
            if auto_submit
            else "Bei mehrteiligen Aufgaben/Quizzen darfst du auf 'Weiter' / 'Nächste Frage' klicken, um zur nächsten Frage zu kommen. Klicke aber NICHT auf ein endgültiges 'Test abgeben' / 'Submit' / 'Absenden' am allerletzten Ende — gib dann action='done' zurück."
        )
        extra = f"\nAUFGABE / ZUSATZANWEISUNG VOM NUTZER:\n{custom_prompt.strip()}\n" if custom_prompt.strip() else ""
        role_guide = (
            "Du bist ein hochpräziser visueller Desktop-Aufgaben-Agent.\n"
            "Du bekommst nach JEDER einzelnen Aktion einen brandneuen Screenshot und entscheidest genau den NÄCHSTEN Schritt.\n"
            f"- {submit_rule}\n"
            "- Betrachte JEDEN neuen Screenshot frisch! Bei Multiple-Choice-Fragen, die nacheinander am gleichen Platz erscheinen, "
            "wähle NICHT aus Gewohnheit die alte Position, sondern lies die NEUE Frage & ALLE neuen Antwort-Optionen im AKTUELLEN Bild und klicke genau auf die Mitte der NEUEN richtigen Antwort!\n"
            "- Wenn eine Aufgabe bereits komplett gelöst / ausgewertet ist, gib action='done' zurück.\n"
            f"{extra}"
        )

    system_prompt = (
        f"{role_guide}\n"
        "Antworte AUSSCHLIESSLICH mit einem gültigen JSON-Objekt (kein Markdown, kein Text davor/danach).\n"
        "Koordinaten x und y sind IMMER normiert von 0 bis 1000 relativ zum AKTUELLEN DESKTOP-SCREENSHOT (NICHT zu Referenzbildern!).\n\n"
        "Pflichtfelder in jedem JSON:\n"
        '- "observation": Kurze Beschreibung, was JETZT auf dem AKTUELLEN Desktop-Screenshot zu sehen ist.\n'
        '- "reasoning": Warum genau dieser nächste Schritt richtig ist.\n'
        '- "action": Eine der folgenden Aktionen:\n'
        '  1. {"observation":"...","reasoning":"...","action":"click","x":420,"y":310}\n'
        '  2. {"observation":"...","reasoning":"...","action":"double_click","x":420,"y":310}\n'
        '  3. {"observation":"...","reasoning":"...","action":"right_click","x":420,"y":310}\n'
        '  4. {"observation":"...","reasoning":"...","action":"click_and_type","x":420,"y":310,"text":"192.168.1.10","select_all":true,"enter":false}\n'
        '  5. {"observation":"...","reasoning":"...","action":"type_lines","x":500,"y":500,"lines":["enable","configure terminal","hostname R1","end","wr"]}\n'
        '  6. {"observation":"...","reasoning":"...","action":"type","text":"Antwort","enter":false}\n'
        '  7. {"observation":"...","reasoning":"...","action":"key","key":"Return|Tab|BackSpace|Escape"}\n'
        '  8. {"observation":"...","reasoning":"...","action":"hotkey","keys":["ctrl","s"]}\n'
        '  9. {"observation":"...","reasoning":"...","action":"move","x":420,"y":310}\n'
        ' 10. {"observation":"...","reasoning":"...","action":"drag","x1":200,"y1":300,"x2":600,"y2":300}\n'
        ' 11. {"observation":"...","reasoning":"...","action":"scroll","direction":"down|up","amount":5}\n'
        ' 12. {"observation":"...","reasoning":"...","action":"wait","seconds":1}\n'
        ' 13. {"observation":"...","reasoning":"...","action":"done","summary":"Kurz was erledigt wurde"}\n\n'
        "Sicherheitsregel: Wenn du ein CAPTCHA, Login-Passwort oder eine Zahlung siehst, brich sofort mit action='done' ab.\n"
        f"- Schritt {step} von {max_steps}. Aktuelle Mausposition im Desktop-Screenshot: {cursor_txt}.\n"
        f"- {state_hint}\n"
        f"- Bisherige Schritte:\n{hist_txt}"
    )

    parts: list[dict] = []
    if task_images:
        parts.append({"text": "REFERENZ-BILDER AUS DEM AUFGABEN-DOKUMENT (nur Vorlage/Netzwerkplan — NICHT hierauf klicken!):"})
        for mime, img_b64 in task_images:
            parts.append({"inline_data": {"mime_type": mime, "data": img_b64}})

    if prev_b64 is not None:
        parts.append({"text": "VORHERIGER Desktop-Screenshot (vor deiner letzten Aktion — nur zum Vergleich):"})
        parts.append({"inline_data": {"mime_type": "image/png", "data": prev_b64}})
        parts.append({"text": "AKTUELLER NEUER Desktop-Screenshot JETZT — berechne alle (x, y) Koordinaten AUSSCHLIESSLICH für DIESES Bild!:"})
        parts.append({"inline_data": {"mime_type": "image/png", "data": current_b64}})
    else:
        parts.append({"text": "AKTUELLER Desktop-Screenshot JETZT — berechne alle (x, y) Koordinaten AUSSCHLIESSLICH für DIESES Bild!:"})
        parts.append({"inline_data": {"mime_type": "image/png", "data": current_b64}})

    models = []
    for m in (model, "gemini-3.5-flash", "gemini-3.5-flash-lite", "gemini-2.5-flash"):
        if m and m not in models:
            models.append(m)

    last_err = ""
    for m in models:
        gen_cfg: dict = {
            "responseMimeType": "application/json",
        }
        if m.startswith("gemini-4-"):
            # Gemini 4 (z.B. gemini-4-hydrogen) nutzt thinkingLevel statt temperature
            lvl = thinking_level.upper() if thinking_level.upper() in ("LOW", "MEDIUM", "HIGH", "XHIGH") else "MEDIUM"
            gen_cfg["thinkingConfig"] = {"thinkingLevel": lvl}
            req_timeout = 90 if lvl != "LOW" else 60
        else:
            gen_cfg["temperature"] = 0.1
            req_timeout = 40

        payload = json.dumps({
            "system_instruction": {"parts": [{"text": system_prompt}]},
            "generationConfig": gen_cfg,
            "contents": [{"role": "user", "parts": parts}],
        }).encode("utf-8")

        url = f"https://generativelanguage.googleapis.com/v1beta/models/{m}:generateContent?key={api_key}"
        req = urllib.request.Request(url, data=payload, headers={"Content-Type": "application/json"}, method="POST")
        try:
            with urllib.request.urlopen(req, timeout=req_timeout) as resp:
                data = json.loads(resp.read().decode("utf-8"))
                resp_parts = data["candidates"][0]["content"].get("parts", [])
                txt = "".join(
                    p.get("text", "") for p in resp_parts
                    if isinstance(p, dict) and not p.get("thought") and "text" in p
                ).strip()
                if not txt and resp_parts:
                    txt = str(resp_parts[-1].get("text", "")).strip()
                if txt.startswith("```"):
                    txt = txt.split("\n", 1)[1].rsplit("```", 1)[0].strip()
                return json.loads(txt)
        except urllib.error.HTTPError as e:
            last_err = e.read().decode("utf-8", errors="replace")[:200]
            continue
        except Exception as e:
            last_err = str(e)
            continue

    raise RuntimeError(last_err or "Gemini API nicht erreichbar")


def main() -> None:
    if check_toggle_running():
        return

    if not shutil.which("ydotool") or not shutil.which("wtype"):
        notify("Auto-Agent Setup fehlt", "Öffne Einstellungen -> Auto-Agent und klicke auf 'Tools installieren'.")
        sys.exit(1)

    cfg = load_json(CONFIG_FILE, {})
    api_key = str(cfg.get("ai", {}).get("geminiApiKey", "")).strip()
    if not api_key or api_key == "DEIN_GEMINI_API_KEY":
        notify("Gemini API-Key fehlt", "Bitte Gemini API-Key in ~/.config/custom-os/config.json eintragen.")
        sys.exit(1)

    acfg = load_json(AGENT_CFG_FILE, DEFAULT_AGENT_CFG)
    profile = str(acfg.get("profile", "general"))
    mode = acfg.get("mode", "fullscreen")
    model = acfg.get("model", "gemini-3.5-flash")
    thinking_level = str(acfg.get("thinkingLevel", "MEDIUM")).upper()
    if thinking_level not in ("LOW", "MEDIUM", "HIGH", "XHIGH"):
        thinking_level = "MEDIUM"
    max_steps = max(1, min(80, int(acfg.get("maxSteps", 25))))
    delay_sec = max(0.3, int(acfg.get("stepDelayMs", 800)) / 1000.0)
    auto_submit = bool(acfg.get("autoSubmit", False))
    custom_prompt = str(acfg.get("customPrompt", ""))
    task_file = str(acfg.get("taskFile", "")).strip()

    file_text, task_images = load_task_file(task_file)
    combined_prompt = custom_prompt.strip()
    if file_text:
        combined_prompt = f"{combined_prompt}\n\n--- INHALT AUS AUFGABEN-DOKUMENT ({os.path.basename(task_file)}) ---\n{file_text}".strip()

    region = None
    if mode == "region":
        region = select_region()
        if not region:
            return

    with open(PID_FILE, "w") as f:
        f.write(str(os.getpid()))

    stop_requested = False

    def handle_sig(_signum, _frame):
        nonlocal stop_requested
        stop_requested = True

    signal.signal(signal.SIGTERM, handle_sig)
    signal.signal(signal.SIGINT, handle_sig)

    mode_label = "Cisco Packet Tracer" if profile == "packettracer" else "Auto-Agent"
    model_labels = {
        "gemini-4-hydrogen": f"Gemini 4 Hydrogen · {thinking_level.capitalize()}",
        "gemini-3.5-flash": "Gemini 3.5 Flash",
        "gemini-3.5-flash-lite": "Gemini 3.5 Flash-Lite",
    }
    model_name = model_labels.get(model, model)
    if task_file and os.path.isfile(task_file):
        task_preview = f"Dokument: {os.path.basename(task_file)} ({len(task_images)} Bild(er))"
    elif custom_prompt.strip():
        task_preview = f"Aufgabe geladen ({len(custom_prompt.strip())} Zeichen)"
    else:
        task_preview = "Arbeitet im Hintergrund"
    notify(f"{mode_label} gestartet ({model_name})", f"{task_preview} · Super + Shift + G zum Stoppen")

    history_log: list[str] = []
    prev_b64: str | None = None
    prev_hash: str | None = None

    try:
        for step in range(1, max_steps + 1):
            if stop_requested:
                break

            b64, digest, ox, oy, ow, oh = capture_screen(region)
            if prev_hash is not None and digest == prev_hash and not stop_requested:
                time.sleep(0.55)
                b64, digest, ox, oy, ow, oh = capture_screen(region)

            if stop_requested:
                break

            screen_changed = (prev_hash is None) or (digest != prev_hash)

            cur_pos = get_cursor_pos()
            cursor_norm = None
            if cur_pos and ow > 0 and oh > 0:
                cx = max(0, min(1000, int(round(((cur_pos[0] - ox) / float(ow)) * 1000.0))))
                cy = max(0, min(1000, int(round(((cur_pos[1] - oy) / float(oh)) * 1000.0))))
                cursor_norm = (cx, cy)

            action_obj = ask_gemini_next_action(
                api_key=api_key,
                model=model,
                profile=profile,
                current_b64=b64,
                prev_b64=prev_b64,
                task_images=task_images,
                screen_changed=screen_changed,
                cursor_norm=cursor_norm,
                step=step,
                max_steps=max_steps,
                history_log=history_log,
                auto_submit=auto_submit,
                custom_prompt=combined_prompt,
                thinking_level=thinking_level,
            )

            prev_b64 = b64
            prev_hash = digest

            act = str(action_obj.get("action", "done")).lower()
            obs = str(action_obj.get("observation", "")).strip()
            reason = str(action_obj.get("reasoning", action_obj.get("reason", action_obj.get("summary", "")))).strip()

            if act == "done":
                notify(f"{mode_label} fertig", reason or f"Nach {step - 1} Schritten abgeschlossen.")
                break

            if act == "wait":
                wait_s = max(0.3, min(3.0, float(action_obj.get("seconds", 1.0))))
                history_log.append(f"Schritt {step}: wait {wait_s}s ({reason[:70]})")
                time.sleep(wait_s)
                continue

            if act == "scroll":
                direction = str(action_obj.get("direction", "down"))
                amount = int(action_obj.get("amount", 5))
                scroll_mouse(direction, amount)
                history_log.append(f"Schritt {step}: scroll {direction} ({reason[:70]})")
            elif act == "hotkey":
                keys = action_obj.get("keys", [])
                if isinstance(keys, list):
                    press_hotkey([str(k) for k in keys])
                history_log.append(f"Schritt {step}: hotkey {keys} ({reason[:70]})")
            elif act == "type_lines":
                if "x" in action_obj and "y" in action_obj:
                    nx = max(0, min(1000, float(action_obj.get("x", 500))))
                    ny = max(0, min(1000, float(action_obj.get("y", 500))))
                    px = int(round(ox + (nx / 1000.0) * ow))
                    py = int(round(oy + (ny / 1000.0) * oh))
                    move_and_click(px, py)
                    time.sleep(0.15)
                lines = action_obj.get("lines", [])
                if isinstance(lines, list):
                    type_lines([str(l) for l in lines])
                history_log.append(f"Schritt {step}: type_lines ({len(lines)} Zeilen CLI) | {reason[:70]}")
            elif act == "move":
                nx = max(0, min(1000, float(action_obj.get("x", 500))))
                ny = max(0, min(1000, float(action_obj.get("y", 500))))
                px = int(round(ox + (nx / 1000.0) * ow))
                py = int(round(oy + (ny / 1000.0) * oh))
                move_cursor(px, py)
                history_log.append(f"Schritt {step}: move ({int(nx)},{int(ny)}) | {reason[:70]}")
            elif act == "drag":
                nx1 = max(0, min(1000, float(action_obj.get("x1", 500))))
                ny1 = max(0, min(1000, float(action_obj.get("y1", 500))))
                nx2 = max(0, min(1000, float(action_obj.get("x2", 500))))
                ny2 = max(0, min(1000, float(action_obj.get("y2", 500))))
                px1 = int(round(ox + (nx1 / 1000.0) * ow))
                py1 = int(round(oy + (ny1 / 1000.0) * oh))
                px2 = int(round(ox + (nx2 / 1000.0) * ow))
                py2 = int(round(oy + (ny2 / 1000.0) * oh))
                drag_mouse(px1, py1, px2, py2)
                history_log.append(f"Schritt {step}: drag ({int(nx1)},{int(ny1)}->{int(nx2)},{int(ny2)}) | {reason[:70]}")
            elif act in ("click", "double_click", "right_click", "click_and_type"):
                nx = max(0, min(1000, float(action_obj.get("x", 500))))
                ny = max(0, min(1000, float(action_obj.get("y", 500))))
                px = int(round(ox + (nx / 1000.0) * ow))
                py = int(round(oy + (ny / 1000.0) * oh))
                move_and_click(px, py, double=(act == "double_click"), right=(act == "right_click"))
                if act == "click_and_type":
                    time.sleep(0.12)
                    type_text(
                        str(action_obj.get("text", "")),
                        press_enter=bool(action_obj.get("enter", False)),
                        select_all=bool(action_obj.get("select_all", False)),
                    )
                history_log.append(f"Schritt {step}: {act} ({int(nx)},{int(ny)}) | {obs[:55]} -> {reason[:65]}")
            elif act == "type":
                type_text(
                    str(action_obj.get("text", "")),
                    press_enter=bool(action_obj.get("enter", False)),
                    select_all=bool(action_obj.get("select_all", False)),
                )
                history_log.append(f"Schritt {step}: type | {reason[:75]}")
            elif act == "key":
                press_key(str(action_obj.get("key", "Return")))
                history_log.append(f"Schritt {step}: key {action_obj.get('key')} | {reason[:75]}")
            else:
                break

            time.sleep(delay_sec)
        else:
            notify(f"{mode_label} fertig", f"Maximal {max_steps} Schritte erreicht.")
    except Exception as e:
        notify(f"{mode_label} Fehler", str(e)[:180])
    finally:
        try:
            if os.path.exists(PID_FILE) and int(open(PID_FILE).read().strip()) == os.getpid():
                os.remove(PID_FILE)
        except Exception:
            pass


if __name__ == "__main__":
    main()
