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

## 5. Sürüm Akışı — TEK KOMUT
Her değişiklik (en küçük fix dahil) şu komutla yayınlanır:

```
node scripts/release.js --notes "Ne düzeltildi / eklendi"     # patch +1: 11.1.2 -> 11.1.3
node scripts/release.js --notes-file notes.md                  # uzun notlar için
node scripts/release.js --notes "..." --no-bump                # aynı sürümü yeniden derle
```

Script sırasıyla: sürümü artırır → src/*, README ve wipesite içindeki sürüm yazılarını/linklerini eşitler → 
pm.cmd run build (prebuild build damgasını electron/build-info.json içine yazar) → gh release create vX.Y.Z (Setup + Portable .exe, notların sonuna <!-- wipe-build: ISO --> damgası eklenir) → launcher ve wipesite commit/push.

**Updater her değişikliği yakalar:** sürüm numarası büyükse VEYA aynı sürümde Release'teki build damgası kurulu build'inkinden yeniden ise güncelleme önerilir. Bu yüzden Release'i her zaman bu script ile yayınla; elle yüklenen, damgasız Release'ler sadece sürüm numarasıyla karşılaştırılır.
Not: Hero başlığı (WIPE 11.1) ve What's New kartları manuel güncellenir; yeni özellik varsa ayrıca ekran görüntülerini yenile (Bölüm 4).