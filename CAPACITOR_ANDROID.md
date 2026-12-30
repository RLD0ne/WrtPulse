# Panduan Build APK / AAB Android (Capacitor) — WrtPulse

Aplikasi **WrtPulse** sudah dikonfigurasi dengan **Capacitor** (`com.wrtpulse.app`) dan mendukung **koneksi langsung ke router OpenWrt (`http://192.168.20.1/ubus`)** dari HP Android tanpa perlu server Node.js perantara.

Saat dijalankan di web browser, aplikasi tetap memakai server proxy `/api/*`. Saat dijalankan di APK Android native (`Capacitor.isNativePlatform()`), aplikasi otomatis memakai **`CapacitorHttp`** bawaan Capacitor untuk menghubungi OpenWrt langsung di jaringan Wi-Fi lokal Anda (bebas kendala CORS WebView), serta menyimpan riwayat pemakaian (per jam, harian, bulanan) secara lokal di perangkat.

## Prasyarat di Komputer Anda

- **Node.js** 20 atau lebih baru
- **Android Studio** (beserta Android SDK & Java JDK 21)
- Router OpenWrt 25.12.7 VM yang berada dalam jaringan Wi-Fi/LAN yang sama dengan HP Android

Pastikan paket berikut terpasang di OpenWrt 25.12.7:

```sh
apk update && apk add uhttpd uhttpd-mod-ubus rpcd rpcd-mod-luci nlbwmon
```

## Langkah Build APK

1. **Export / Clone** proyek ini ke komputer Anda (bisa lewat tombol **GitHub** di AI Studio).
2. Install dependensi dan build proyek web:
   ```sh
   npm install
   npm run build
   ```
3. Sinkronkan aset web ke proyek Android native:
   ```sh
   npx cap sync android
   ```
   *(Jika folder `android/` belum ada di repo hasil clone, jalankan `npx cap add android` terlebih dahulu.)*
4. Buka proyek Android di Android Studio:
   ```sh
   npx cap open android
   ```
5. Di **Android Studio**:
   - Tunggu proses *Gradle Sync* selesai.
   - Untuk mencoba langsung di HP: aktifkan *USB Debugging*, sambungkan HP via kabel, lalu tekan **Run ▶**.
   - Untuk membuat file **APK**: pilih menu **Build → Build Bundle(s) / APK(s) → Build APK(s)**.
   - Untuk rilis ke Play Store (**AAB**): pilih **Build → Generate Signed Bundle / APK → Android App Bundle**.

## Catatan Koneksi HTTP Lokal (`192.168.20.1`)

- File `capacitor.config.ts` sudah mengaktifkan `cleartext: true` dan `CapacitorHttp: { enabled: true }` agar HP dapat memanggil `http://192.168.20.1/ubus` secara langsung.
- File `android/app/src/main/AndroidManifest.xml` sudah dikonfigurasi dengan `android:usesCleartextTraffic="true"`. Jika router Anda menggunakan HTTPS, ubah protokol ke **HTTPS** di halaman login dan Anda dapat menonaktifkan `usesCleartextTraffic` untuk keamanan ekstra.
- Kata sandi dan token sesi `ubus` hanya disimpan di memori aplikasi selama sesi aktif (tidak ditulis ke penyimpanan permanen HP).
