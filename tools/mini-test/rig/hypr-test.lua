hl.monitor({ output = "", mode = "1280x800@60", position = "auto", scale = "1.25" })
hl.config({
  animations = { enabled = false },
  decoration = { blur = { enabled = false }, shadow = { enabled = false } },
  input = { follow_mouse = 1 },
  misc = { disable_hyprland_logo = true, disable_splash_rendering = true, focus_on_activate = true },
  ecosystem = { no_update_news = true, no_donation_nag = true },
})
hl.window_rule({ match = { class = ".*" }, suppress_event = "maximize", opacity = "0.97 0.9" })
hl.bind("SUPER + mouse:272", hl.dsp.window.drag(), { mouse = true })
hl.bind("SUPER + mouse:273", hl.dsp.window.resize(), { mouse = true })
