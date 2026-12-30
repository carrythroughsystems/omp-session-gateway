- `install` can omit `--origin` and `--allow` on a reinstall, which keeps the configured values. A
  first install can omit `--origin`, read from `tailscale status`, but still requires `--allow`.
