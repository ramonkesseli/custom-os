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

PID_FILE = "/tmp/custom-os-agent.pid"
SHOT_FILE = "/tmp/custom-os-agent-shot.png"
CONFIG_FILE = os.path.expanduser("~/.config/custom-os/config.json")
AGENT_CFG_FILE = os.path.expanduser("~/.config/custom-os/agent.json")

DEFAULT_AGENT_CFG = {
    "profile": "general",      # "general" oder "packettracer"
    "mode": "fullscreen",      # "fullscreen" oder "region"
    "model": "gemini-3.5-flash",
    "maxSteps": 25,
    "stepDelayMs": 800,
    "autoSubmit": False,
    "customPrompt": "",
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


def press_key(key_name: str) -> None:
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
    mapped = key_map.get(key_name.lower(), key_name)
    if shutil.which("wtype"):
        subprocess.run(["wtype", "-k", mapped], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)


def press_hotkey(keys: list[str]) -> None:
    """Führt Tastenkombinationen wie ['ctrl', 'a'] oder ['alt', 'F4'] über wtype aus."""
    if not keys or not shutil.which("wtype"):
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
        time.sleep(0.05)
        press_key("BackSpace")
        time.sleep(0.05)
    if text:
        if shutil.which("wtype"):
            subprocess.run(["wtype", "--", text], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        else:
            subprocess.run(["ydotool", "type", "--", text], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    if press_enter:
        time.sleep(0.06)
        press_key("Return")


def type_lines(lines: list[str]) -> None:
    """Tippt einen kompletten Cisco-IOS-CLI-Block Zeile für Zeile mit Enter und kleiner Pause."""
    for line in lines:
        s = str(line)
        if s:
            if shutil.which("wtype"):
                subprocess.run(["wtype", "--", s], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            else:
                subprocess.run(["ydotool", "type", "--", s], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        time.sleep(0.05)
        press_key("Return")
        time.sleep(0.14)


def ask_gemini_next_action(
    api_key: str,
    model: str,
    profile: str,
    current_b64: str,
    prev_b64: str | None,
    screen_changed: bool,
    cursor_norm: tuple[int, int] | None,
    step: int,
    max_steps: int,
    history_log: list[str],
    auto_submit: bool,
    custom_prompt: str,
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
            else "AUFGABE: Analysiere die sichtbare Cisco Packet Tracer Aufgabe (z. B. im Activity/Instructions-Fenster oder auf der Arbeitsfläche) und baue bzw. konfiguriere das Netzwerk vollständig."
        )
        role_guide = (
            "Du bist ein Cisco-CCNA-Experte & Packet-Tracer-Automatisierungs-Agent.\n"
            "Du baust Netzwerke direkt in Cisco Packet Tracer (Geräte platzieren, verkabeln, IP-Konfiguration & Cisco IOS CLI).\n\n"
            f"{task_block}\n\n"
            "CISCO PACKET TRACER BEDIENUNGS-REGELN:\n"
            "1. GERÄTE PLATZIEREN (unten links):\n"
            "   - Erst Hauptkategorie klicken (z. B. Network Devices / End Devices), dann Unterkategorie (Routers / Switches), "
            "dann das gewünschte Modell (z. B. 2911, 2960-24TT, PC-PT, Server-PT) anklicken, und im nächsten Schritt auf eine freie Stelle "
            "der weissen Arbeitsfläche klicken (click -> click, mit gutem Abstand zueinander!).\n"
            "2. VERKABELN:\n"
            "   - Unten links auf das Blitz-Symbol (Connections) klicken -> dann auf den orangenen Blitz 'Automatically Choose Connection Type' "
            "(oder das gezielt geforderte Kabel wie Copper Straight-Through / Serial) -> dann Gerät A klicken -> dann Gerät B klicken "
            "(bei manuellem Kabel im kleinen Port-Menü den gewünschten Port wählen).\n"
            "3. PC / SERVER KONFIGURIEREN:\n"
            "   - Auf den PC/Server klicken -> im Popup auf Tab 'Desktop' -> 'IP Configuration' -> Felder mit 'click_and_type' und '\"select_all\": true' "
            "ausfüllen (IPv4 Address, Subnet Mask, Default Gateway, DNS Server) -> Fenster schliessen (X oben rechts oder hotkey ['alt','F4']).\n"
            "4. ROUTER / SWITCH PER CLI KONFIGURIEREN (SEHR SCHNELL!):\n"
            "   - Auf Router/Switch klicken -> im Popup auf Tab 'CLI' klicken -> wenn dort 'Continue with configuration dialog? [yes/no]:' steht, "
            "mit 'type_lines' direkt ['no', '', 'enable', 'configure terminal', ...] senden!\n"
            "   - Nutze 'type_lines' mit (x, y) in das CLI-Fenster, um einen KOMPLETTEN Cisco-IOS-Konfigurationsblock in EINEM Schritt einzutippen "
            "(z. B. hostname, vlan, interface, ip address, no shutdown, switchport mode access/trunk, ip dhcp pool, ip route / router ospf, end, write memory)!\n"
            "   - Danach Popup schliessen (X oder hotkey ['alt','F4']) und weiter zum nächsten Gerät.\n"
            "5. Wenn alle geforderten Geräte gebaut, verkabelt, konfiguriert (und grüne Link-Dreiecke bzw. vollständige Konfiguration erreicht) sind -> action='done' mit kurzer Zusammenfassung.\n"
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
        "Koordinaten x und y sind IMMER normiert von 0 bis 1000 relativ zum AKTUELLEN Screenshot (0,0 = oben links; 1000,1000 = unten rechts).\n\n"
        "Pflichtfelder in jedem JSON:\n"
        '- "observation": Kurze Beschreibung, was JETZT auf dem AKTUELLEN Bild zu sehen ist.\n'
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
        f"- Schritt {step} von {max_steps}. Aktuelle Mausposition im Bild: {cursor_txt}.\n"
        f"- {state_hint}\n"
        f"- Bisherige Schritte:\n{hist_txt}"
    )

    parts: list[dict] = []
    if prev_b64 is not None:
        parts.append({"text": "BILD 1 (VORHERIGER Zustand vor deiner letzten Aktion — nur zum Vergleich):"})
        parts.append({"inline_data": {"mime_type": "image/png", "data": prev_b64}})
        parts.append({"text": "BILD 2 (AKTUELLER NEUER Zustand JETZT — lies NUR dieses Bild für deine nächste Aktion und Koordinaten!):"})
        parts.append({"inline_data": {"mime_type": "image/png", "data": current_b64}})
    else:
        parts.append({"text": "AKTUELLER Screenshot JETZT — analysiere die Aufgabe und gib den ersten JSON-Schritt zurück:"})
        parts.append({"inline_data": {"mime_type": "image/png", "data": current_b64}})

    payload = json.dumps({
        "system_instruction": {"parts": [{"text": system_prompt}]},
        "generationConfig": {
            "temperature": 0.1,
            "responseMimeType": "application/json",
        },
        "contents": [{"role": "user", "parts": parts}],
    }).encode("utf-8")

    models = []
    for m in (model, "gemini-3.5-flash", "gemini-3.5-flash-lite", "gemini-2.5-flash"):
        if m and m not in models:
            models.append(m)

    last_err = ""
    for m in models:
        url = f"https://generativelanguage.googleapis.com/v1beta/models/{m}:generateContent?key={api_key}"
        req = urllib.request.Request(url, data=payload, headers={"Content-Type": "application/json"}, method="POST")
        try:
            with urllib.request.urlopen(req, timeout=35) as resp:
                data = json.loads(resp.read().decode("utf-8"))
                txt = data["candidates"][0]["content"]["parts"][0]["text"].strip()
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
    max_steps = max(1, min(80, int(acfg.get("maxSteps", 25))))
    delay_sec = max(0.3, int(acfg.get("stepDelayMs", 800)) / 1000.0)
    auto_submit = bool(acfg.get("autoSubmit", False))
    custom_prompt = str(acfg.get("customPrompt", ""))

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
    task_preview = f"Aufgabe geladen ({len(custom_prompt.strip())} Zeichen)" if custom_prompt.strip() else "Arbeitet im Hintergrund"
    notify(f"{mode_label} gestartet", f"{task_preview} · Super + Shift + G zum Stoppen")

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
                screen_changed=screen_changed,
                cursor_norm=cursor_norm,
                step=step,
                max_steps=max_steps,
                history_log=history_log,
                auto_submit=auto_submit,
                custom_prompt=custom_prompt,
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
