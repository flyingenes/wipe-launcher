// i18n.js - WIPE Launcher Internationalization (English + Turkish)
// Static markup is translated through attributes:
//   data-i18n="key"        -> textContent
//   data-i18n-ph="key"     -> placeholder
//   data-i18n-title="key"  -> title
const TRANSLATIONS = {
  en: {
    'nav.home': 'Home', 'nav.versions': 'Versions', 'nav.browse': 'Browse', 'nav.skins': 'Skins', 'nav.console': 'Console',
    'nav.settings': 'Settings', 'nav.accounts': 'Accounts',

    'skins.title': 'Skin Manager',
    'skins.desc': 'Player customization, Ely.by integration, and live paperdoll preview',
    'skins.activePlayer': 'Active Player', 'skins.modelClassic': 'Classic (4px)', 'skins.modelSlim': 'Slim (3px)',
    'skins.flipFront': 'Front', 'skins.flipBack': 'Back',
    'skins.elyTitle': 'Ely.by Integration',
    'skins.elyDesc': 'Direct sync with your Ely.by skin and cape. Zero setup needed.',
    'skins.elyPlaceholder': 'Ely.by username, e.g. Notch', 'skins.loadEly': 'Load from Ely.by',
    'skins.mojangTitle': 'Minecraft Nickname',
    'skins.mojangDesc': 'Copy the skin of any official Minecraft player',
    'skins.mojangPlaceholder': 'Player username', 'skins.loadMojang': 'Fetch Skin',
    'skins.customTitle': 'Custom Skin File',
    'skins.customDesc': 'Import any 64x64 or 64x32 PNG skin from your computer',
    'skins.browseFile': 'Browse .PNG File', 'skins.presetsTitle': 'Saved Presets',
    'skins.apply': 'Equip Skin', 'skins.equipped': 'Equipped',
    'skins.hasCape': 'Cape active', 'skins.noCape': 'No cape',
    'skins.sourceEly': 'Ely.by Skin', 'skins.sourceMojang': 'Minecraft Skin',
    'skins.sourceCustom': 'Custom File', 'skins.sourceDefault': 'Default',
    'skins.saveSuccess': 'Skin equipped successfully!',

    'home.greeting1': 'What are we cooking today, {user}?',
    'home.greeting2': 'Welcome back, {user}',
    'home.greeting3': 'Ready to conquer, {user}?',
    'home.yourVersions': 'Your versions', 'home.allVersions': 'All versions',
    'home.browseMods': 'Browse mods', 'home.noVersions': 'No versions yet',
    'home.noVersionsSub': 'Create one to get started',

    'play.instanceFolder': 'Instance folder',

    'instances.title': 'Versions',
    'instances.desc': 'Isolated Minecraft folders, mod loaders and memory allocation',
    'instances.create': 'New Version', 'instances.folder': 'Open folder', 'instances.delete': 'Delete',
    'instances.selected': 'Selected', 'instances.select': 'Select',

    'mods.installingTo': 'Installing to', 'mods.loader': 'Loader', 'mods.allLoaders': 'All loaders',
    'mods.gameVersion': 'Game version', 'mods.allVersions': 'All versions', 'mods.sortBy': 'Sort by',
    'mods.sortDownloads': 'Most downloads', 'mods.sortFollows': 'Most followed',
    'mods.sortNewest': 'Newest', 'mods.sortUpdated': 'Recently updated',
    'mods.poweredBy': 'Powered by Modrinth',
    'mods.search': 'Search', 'mods.install': 'Install', 'mods.by': 'by',
    'mods.searchPh': 'Search mods, e.g. Sodium, Iris, Lithium, AppleSkin',
    'mods.searching': 'Searching Modrinth...',
    'mods.noResults': 'No mods match your filters.',
    'mods.availableVersions': 'Available versions',
    'mods.matchesProfile': 'Matches profile',
    'mods.filterPh': 'Filter versions, e.g. 1.20.1',
    'mods.loadingVersions': 'Loading version history...',
    'mods.noVersionMatch': 'No version files match the current filter.',
    'mods.content': 'Content', 'mods.typeMods': 'Mods', 'mods.typeResourcepacks': 'Resource Packs', 'mods.typeShaders': 'Shaders',
    'mods.searchPhResourcepacks': 'Search resource packs, e.g. Faithful, Bare Bones, Fresh Animations',
    'mods.searchPhShaders': 'Search shaders, e.g. Complementary, BSL, Bliss, MakeUp',
    'mods.installing': 'Installing...', 'mods.installed': 'Installed', 'mods.reinstallHint': 'Click to reinstall or update',
    'mods.downloads': 'downloads',

    'accounts.addPlayer': 'Add player', 'accounts.manage': 'Manage accounts',
    'accounts.addAndSelect': 'Add & Select',
    'accounts.quickAddPh': 'Offline player username, e.g. WipePlayer',
    'accounts.selectPlayer': 'Select', 'accounts.activePlayer': 'Active', 'accounts.cracked': 'Offline account',
    'accounts.remove': 'Remove',

    'console.title': 'Console',
    'console.desc': 'Live game output, launcher events and crash diagnostics',
    'console.clear': 'Clear', 'console.copyLogs': 'Copy Logs',

    'settings.groupLauncher': 'Launcher', 'settings.groupGame': 'Game', 'settings.groupPlayers': 'Players',
    'settings.navAppearance': 'Appearance', 'settings.navPreferences': 'Preferences',
    'settings.navJava': 'Java & Memory', 'settings.navDisplay': 'Display', 'settings.navAccounts': 'Accounts',
    'settings.appearanceDesc': 'Choose how the launcher looks.',
    'settings.preferencesDesc': 'Language, version list and launcher behaviour.',
    'settings.javaDesc': 'Runtime, memory allocation and JVM arguments.',
    'settings.displayDesc': 'Game window size on launch.',
    'settings.accountsDesc': 'Offline usernames with RFC 4122 v3 MD5 UUIDs.',
    'settings.save': 'Save',
    'settings.darkTheme': 'Dark', 'settings.darkDesc': 'Pure obsidian surfaces, easy on the eyes',
    'settings.lightTheme': 'Light', 'settings.lightDesc': 'Crisp, high-contrast light mode',
    'settings.language': 'Language / Dil', 'settings.languageDesc': 'Select your preferred display language',
    'settings.snapshots': 'Show snapshots in version list',
    'settings.snapshotsDesc': 'Include experimental snapshots and pre-releases',
    'settings.joinedNotif': 'Show "Joined on WIPE" notification',
    'settings.joinedNotifDesc': 'Display a status card when Minecraft starts',
    'settings.maxRam': 'Max RAM allocation (-Xmx)', 'settings.maxRamDesc': 'Memory dedicated to Minecraft',
    'settings.javaPath': 'Java executable path',
    'settings.javaPathDesc': 'Leave empty to auto-detect and auto-download Java 25 / 21 / 17 / 8',
    'settings.javaPh': 'Auto-managed',
    'settings.browse': 'Browse', 'settings.jvmFlags': 'Custom JVM flags',
    'settings.jvmFlagsDesc': 'Additional parameters passed to Java',
    'settings.res': 'Resolution', 'settings.resDesc': 'Minecraft window width and height',
    'settings.closeLauncher': 'Close launcher on game start',
    'settings.closeLauncherDesc': 'Frees memory while Minecraft is active',

    'modal.addPlayer': 'Add offline player', 'modal.playerUsername': 'Player username',
    'modal.usernamePh': 'e.g. WipePlayer', 'modal.usernameHint': '3-16 characters (letters, numbers, underscore).',
    'modal.cancel': 'Cancel', 'modal.createInstance': 'New version', 'modal.create': 'Create',
    'modal.instanceName': 'Name', 'modal.mcVersion': 'Minecraft version', 'modal.modLoader': 'Mod loader',

    'game.starting': 'Starting...', 'game.running': 'Running', 'game.launch': 'Launch',
    'joined.title': 'Joined on WIPE', 'joined.playing': 'Playing', 'joined.badge': 'Online',
    'toast.settingsSaved': 'Settings saved',
    'welcome.hello': 'Welcome back,', 'welcome.skip': 'Click to skip', 'welcome.ready': 'Ready',
    'settings.welcome': 'Play welcome animation', 'settings.welcomeDesc': 'Short intro after the loading screen',
    'settings.autoUpdate': 'Check for updates automatically',
    'settings.autoUpdateDesc': 'Notify when a newer WIPE release is published on GitHub',
    'settings.updateRowLabel': 'Launcher updates',
    'settings.updateRowDesc': 'Current build: WIPE V11.1 (v11.1.3)',
    'settings.checkUpdates': 'Check for Updates',
    'settings.checkingUpdates': 'Checking...',

    'updater.navPill': 'Update',
    'updater.eyebrow': 'UPDATE AVAILABLE',
    'updater.subtitle': 'A newer build of WIPE Launcher is ready to download and install.',
    'updater.current': 'Current',
    'updater.latest': 'New Release',
    'updater.changelog': 'What changed',
    'updater.noNotes': 'Performance improvements, stability fixes and launcher refinements.',
    'updater.targetSetup': 'NSIS Installer',
    'updater.targetPortable': 'Portable Build',
    'updater.later': 'Later',
    'updater.cancel': 'Cancel',
    'updater.cancelled': 'Update download cancelled',
    'updater.viewGithub': 'Release Page',
    'updater.downloadInstall': 'Update Now',
    'updater.downloading': 'Downloading update...',
    'updater.installing': 'Launching installer...',
    'updater.upToDate': 'WIPE V11.1 is up to date (v{ver})',
    'updater.checkFailed': 'Could not check updates: {err}',
    'updater.downloadFailed': 'Update download failed: {err}',
  },
  tr: {
    'nav.home': 'Ana Sayfa', 'nav.versions': 'Sürümler', 'nav.browse': 'Keşfet', 'nav.skins': 'Kostümler', 'nav.console': 'Konsol',
    'nav.settings': 'Ayarlar', 'nav.accounts': 'Hesaplar',

    'skins.title': 'Kostüm Yöneticisi',
    'skins.desc': 'Oyuncu görünümü özelleştirme, Ely.by entegrasyonu ve canlı önizleme',
    'skins.activePlayer': 'Aktif Oyuncu', 'skins.modelClassic': 'Klasik (4px)', 'skins.modelSlim': 'İnce (3px)',
    'skins.flipFront': 'Ön', 'skins.flipBack': 'Arka',
    'skins.elyTitle': 'Ely.by Entegrasyonu',
    'skins.elyDesc': 'Ely.by kostümünüz ve pelerininizle doğrudan eşitleme. Sıfır karmaşa.',
    'skins.elyPlaceholder': 'Ely.by kullanıcı adı, örn. Notch', 'skins.loadEly': 'Ely.by\'den Yükle',
    'skins.mojangTitle': 'Minecraft Kullanıcı Adı',
    'skins.mojangDesc': 'Resmi bir Minecraft oyuncusunun kostümünü kopyalayın',
    'skins.mojangPlaceholder': 'Oyuncu kullanıcı adı', 'skins.loadMojang': 'Kostümü Getir',
    'skins.customTitle': 'Özel Kostüm Dosyası',
    'skins.customDesc': 'Bilgisayarınızdan 64x64 veya 64x32 PNG kostüm dosyası yükleyin',
    'skins.browseFile': '.PNG Dosyası Seç', 'skins.presetsTitle': 'Kayıtlı Kostümler',
    'skins.apply': 'Kostümü Kuşan', 'skins.equipped': 'Kuşanıldı',
    'skins.hasCape': 'Pelerin aktif', 'skins.noCape': 'Pelerin yok',
    'skins.sourceEly': 'Ely.by Kostümü', 'skins.sourceMojang': 'Minecraft Kostümü',
    'skins.sourceCustom': 'Özel Dosya', 'skins.sourceDefault': 'Varsayılan',
    'skins.saveSuccess': 'Kostüm başarıyla kuşanıldı!',

    'home.greeting1': 'Bugün ne pişiriyoruz, {user}?',
    'home.greeting2': 'Tekrar hoş geldin, {user}',
    'home.greeting3': 'Fethetmeye hazır mısın, {user}?',
    'home.yourVersions': 'Sürümlerin', 'home.allVersions': 'Tüm sürümler',
    'home.browseMods': 'Modlara göz at', 'home.noVersions': 'Henüz sürüm yok',
    'home.noVersionsSub': 'Başlamak için bir tane oluştur',

    'play.instanceFolder': 'Profil klasörü',

    'instances.title': 'Sürümler',
    'instances.desc': 'İzole Minecraft klasörleri, mod yükleyiciler ve bellek tahsisi',
    'instances.create': 'Yeni Sürüm', 'instances.folder': 'Klasörü aç', 'instances.delete': 'Sil',
    'instances.selected': 'Seçili', 'instances.select': 'Seç',

    'mods.installingTo': 'Yüklenecek yer', 'mods.loader': 'Yükleyici', 'mods.allLoaders': 'Tüm yükleyiciler',
    'mods.gameVersion': 'Oyun sürümü', 'mods.allVersions': 'Tüm sürümler', 'mods.sortBy': 'Sırala',
    'mods.sortDownloads': 'En çok indirilen', 'mods.sortFollows': 'En çok takip edilen',
    'mods.sortNewest': 'En yeni', 'mods.sortUpdated': 'Son güncellenen',
    'mods.poweredBy': 'Modrinth altyapısı',
    'mods.search': 'Ara', 'mods.install': 'Yükle', 'mods.by': '',
    'mods.searchPh': 'Mod ara, örn. Sodium, Iris, Lithium, AppleSkin',
    'mods.searching': 'Modrinth\'te aranıyor...',
    'mods.noResults': 'Filtrelerinize uygun mod bulunamadı.',
    'mods.availableVersions': 'Mevcut sürümler',
    'mods.matchesProfile': 'Profile uyumlu',
    'mods.filterPh': 'Sürüm filtrele, örn. 1.20.1',
    'mods.loadingVersions': 'Sürüm geçmişi yükleniyor...',
    'mods.noVersionMatch': 'Filtreye uyan sürüm dosyası yok.',
    'mods.content': 'İçerik', 'mods.typeMods': 'Modlar', 'mods.typeResourcepacks': 'Kaynak Paketleri', 'mods.typeShaders': 'Gölgelendiriciler',
    'mods.searchPhResourcepacks': 'Kaynak paketleri ara, örn. Faithful, Bare Bones, Fresh Animations',
    'mods.searchPhShaders': 'Gölgelendirici ara, örn. Complementary, BSL, Bliss, MakeUp',
    'mods.installing': 'Yükleniyor...', 'mods.installed': 'Yüklendi', 'mods.reinstallHint': 'Yeniden yükle veya güncelle',
    'mods.downloads': 'indirme',

    'accounts.addPlayer': 'Oyuncu ekle', 'accounts.manage': 'Hesapları yönet',
    'accounts.addAndSelect': 'Ekle ve Seç',
    'accounts.quickAddPh': 'Çevrimdışı oyuncu adı, örn. WipePlayer',
    'accounts.selectPlayer': 'Seç', 'accounts.activePlayer': 'Aktif', 'accounts.cracked': 'Çevrimdışı hesap',
    'accounts.remove': 'Kaldır',

    'console.title': 'Konsol',
    'console.desc': 'Canlı oyun çıktısı, başlatıcı olayları ve çökme tanılaması',
    'console.clear': 'Temizle', 'console.copyLogs': 'Logları Kopyala',

    'settings.groupLauncher': 'Başlatıcı', 'settings.groupGame': 'Oyun', 'settings.groupPlayers': 'Oyuncular',
    'settings.navAppearance': 'Görünüm', 'settings.navPreferences': 'Tercihler',
    'settings.navJava': 'Java ve Bellek', 'settings.navDisplay': 'Ekran', 'settings.navAccounts': 'Hesaplar',
    'settings.appearanceDesc': 'Başlatıcının görünümünü seçin.',
    'settings.preferencesDesc': 'Dil, sürüm listesi ve başlatıcı davranışı.',
    'settings.javaDesc': 'Çalışma ortamı, bellek tahsisi ve JVM parametreleri.',
    'settings.displayDesc': 'Oyun açılırken pencere boyutu.',
    'settings.accountsDesc': 'RFC 4122 v3 MD5 UUID ile çevrimdışı kullanıcı adları.',
    'settings.save': 'Kaydet',
    'settings.darkTheme': 'Koyu', 'settings.darkDesc': 'Saf obsidyen koyu yüzeyler, göz yormaz',
    'settings.lightTheme': 'Açık', 'settings.lightDesc': 'Net, yüksek kontrastlı açık mod',
    'settings.language': 'Language / Dil', 'settings.languageDesc': 'Tercih ettiğiniz dili seçin',
    'settings.snapshots': 'Sürüm listesinde snapshot\'ları göster',
    'settings.snapshotsDesc': 'Deneysel snapshot ve ön sürümleri dahil et',
    'settings.joinedNotif': '"WIPE\'a Katıldı" bildirimini göster',
    'settings.joinedNotifDesc': 'Minecraft başladığında durum kartı göster',
    'settings.maxRam': 'Maksimum RAM tahsisi (-Xmx)', 'settings.maxRamDesc': 'Minecraft\'a ayrılan bellek',
    'settings.javaPath': 'Java çalıştırılabilir yolu',
    'settings.javaPathDesc': 'Otomatik algılama ve indirme için boş bırakın',
    'settings.javaPh': 'Otomatik yönetim',
    'settings.browse': 'Gözat', 'settings.jvmFlags': 'Özel JVM bayrakları',
    'settings.jvmFlagsDesc': 'Java\'ya iletilen ek parametreler',
    'settings.res': 'Çözünürlük', 'settings.resDesc': 'Minecraft pencere genişliği ve yüksekliği',
    'settings.closeLauncher': 'Oyun başlayınca başlatıcıyı kapat',
    'settings.closeLauncherDesc': 'Minecraft aktifken belleği serbest bırakır',

    'modal.addPlayer': 'Çevrimdışı oyuncu ekle', 'modal.playerUsername': 'Oyuncu adı',
    'modal.usernamePh': 'örn. WipePlayer', 'modal.usernameHint': '3-16 karakter (harf, rakam, alt çizgi).',
    'modal.cancel': 'İptal', 'modal.createInstance': 'Yeni sürüm', 'modal.create': 'Oluştur',
    'modal.instanceName': 'Ad', 'modal.mcVersion': 'Minecraft sürümü', 'modal.modLoader': 'Mod yükleyici',

    'game.starting': 'Başlatılıyor...', 'game.running': 'Çalışıyor', 'game.launch': 'Başlat',
    'joined.title': 'WIPE\'a katıldı', 'joined.playing': 'Oynuyor:', 'joined.badge': 'Çevrimiçi',
    'toast.settingsSaved': 'Ayarlar kaydedildi',
    'welcome.hello': 'Tekrar hoş geldin,', 'welcome.skip': 'Geçmek için tıkla', 'welcome.ready': 'Hazır',
    'settings.welcome': 'Karşılama animasyonunu oynat', 'settings.welcomeDesc': 'Yükleme ekranından sonra kısa giriş',
    'settings.autoUpdate': 'Güncellemeleri otomatik denetle',
    'settings.autoUpdateDesc': 'GitHub üzerinde yeni WIPE sürümü yayınlandığında bildir',
    'settings.updateRowLabel': 'Başlatıcı güncellemeleri',
    'settings.updateRowDesc': 'Mevcut yapı: WIPE V11.1 (v11.1.3)',
    'settings.checkUpdates': 'Güncellemeleri Denetle',
    'settings.checkingUpdates': 'Denetleniyor...',

    'updater.navPill': 'Güncelleme',
    'updater.eyebrow': 'GÜNCELLEME BULUNDU',
    'updater.subtitle': 'Yeni bir WIPE Launcher sürümü indirilmeye ve kurulmaya hazır.',
    'updater.current': 'Mevcut',
    'updater.latest': 'Yeni Sürüm',
    'updater.changelog': 'Değişiklik notları',
    'updater.noNotes': 'Performans iyileştirmeleri, kararlılık düzeltmeleri ve arayüz geliştirmeleri.',
    'updater.targetSetup': 'NSIS Kurulum',
    'updater.targetPortable': 'Taşınabilir Sürüm',
    'updater.later': 'Daha Sonra',
    'updater.cancel': 'İptal',
    'updater.cancelled': 'Güncelleme indirmesi iptal edildi',
    'updater.viewGithub': 'Sürüm Sayfası',
    'updater.downloadInstall': 'Şimdi Güncelle',
    'updater.downloading': 'Güncelleme indiriliyor...',
    'updater.installing': 'Kurulum başlatılıyor...',
    'updater.upToDate': 'WIPE V11.1 güncel (v{ver})',
    'updater.checkFailed': 'Güncelleme denetlenemedi: {err}',
    'updater.downloadFailed': 'Güncelleme indirilemedi: {err}',
  }
};

let currentLanguage = 'en';

function t(key) {
  const table = TRANSLATIONS[currentLanguage];
  if (table && key in table) return table[key];
  return key in TRANSLATIONS.en ? TRANSLATIONS.en[key] : key;
}

function setLanguage(lang) {
  currentLanguage = TRANSLATIONS[lang] ? lang : 'en';
  document.documentElement.lang = currentLanguage;
  applyStaticTranslations();
}

function applyStaticTranslations(root = document) {
  root.querySelectorAll('[data-i18n]').forEach((el) => {
    el.textContent = t(el.getAttribute('data-i18n'));
  });
  root.querySelectorAll('[data-i18n-ph]').forEach((el) => {
    el.placeholder = t(el.getAttribute('data-i18n-ph'));
  });
  root.querySelectorAll('[data-i18n-title]').forEach((el) => {
    el.title = t(el.getAttribute('data-i18n-title'));
  });
}
