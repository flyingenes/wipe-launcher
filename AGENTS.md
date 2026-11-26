# AGENTS.md — WIPE Launcher

Bu dosya bu depo üzerinde çalışan tüm AI ajanları için kalıcı kurallardır.

## 1. Tasarım Kuralları (ZORUNLU)
Her UI değişikliğinden önce `DESIGNRULES.md` dosyasını oku ve harfiyen uy:
- Yaygın/AI-slop fontlar yok (Inter vb. yasak). Kullanılan aileler: **Satoshi**, **JetBrains Mono**, marka için **LostInSouth**.
- Emoji ve herkesin kullandığı Lucide ikonları yok. Depodaki Untitled UI tabanlı `src/icons.js` / `src/assets/icons` setini kullan.
- Mor/AI renkleri ve slop gradient yok. Palet: saf obsidyen (`#070708`) + yüksek kontrast monokrom; website'te kobalt (`#2f62ff`) vurgu.
- Animasyonlar akıcı ve modern olmalı (`cubic-bezier(0.16, 1, 0.3, 1)`, yönsel blur/ölçek geçişleri); `prefers-reduced-motion` desteklenmeli.

## 2. GitHub Bağlantısı
- Hesap: **https://github.com/flyingenes** (`gh` CLI ile giriş yapılmış durumda).
- Launcher deposu: `flyingenes/wipe-launcher` (bu klasör, `main` branch).
- Website deposu: `flyingenes/wipesite` → https://flyingenes.github.io/wipesite/ (GitHub Pages, `main` / root).
- Sürümler **GitHub Releases** üzerinden yayınlanır; tag biçimi `vX.Y.Z` (ör. `v11.1.0`).
- Release asset adları GitHub tarafından noktalı hale gelir: `WIPE.V11.1.Setup.exe`, `WIPE.V11.1.exe`.
- Komut notu: PowerShell'de `npm.cmd` kullan; `gh` yolu `C:\Program Files\GitHub CLI\gh.exe`.

## 3. Auto Updater
- Launcher açılışta `electron/services/updater.js` ile `releases/latest` API'sini kontrol eder; yeni sürüm varsa **UPDATE AVAILABLE / GÜNCELLEME BULUNDU** modalı çıkar, NSIS/Portable'a uygun `.exe` indirilip çalıştırılır.
- Güncelleyicinin çalışması için her yeni sürümde `package.json` `version` değeri artırılmalı ve Release'e **hem Setup hem Portable .exe** yüklenmelidir (asset adında `setup` geçen = installer).
- Ayarlar > Tercihler içinde otomatik denetim anahtarı ve manuel "Check for Updates" butonu vardır.

## 4. Her Yenilik Website ile Eşitlenir (ZORUNLU)
Launcher'da yeni özellik/sürüm çıktığında aynı iş içinde `wipesite` de güncellenmelidir:
1. Sürüm yazıları (title, hero, karşılaştırma tablosu, lisans modalı, `js/app.js` içindeki `RELEASE_TAG` ve dosya adları).
2. "What's New" kartları ve özellik satırları (EN + TR çeviriler).
3. Ekran görüntüleri (`wipesite/assets/screenshots/*.png`) güncel launcher'dan yeniden alınmalı.
4. İndirme linkleri yeni Release asset'lerine işaret etmeli.
5. Sırayla: build → `gh release create` → `wipesite` commit/push → Pages linkini doğrula.

## 5. Sürüm Akışı (Özet)
`package.json` version + `artifactName` + `APP_VERSION` (`src/renderer.js`) + splash/i18n metinleri → `npm.cmd run build` → commit/push → `gh release create vX.Y.Z "dist/WIPE VX.Y Setup.exe" "dist/WIPE VX.Y.exe"` → website eşitle.
