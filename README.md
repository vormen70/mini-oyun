# Recep & Cansu – Mini Oyun Dünyası

İnternette uygulama sunucusu veya veritabanı kurmadan çalışan, mobil uyumlu beş mini oyun:

- **Kafa Kafaya:** Recep veya Cansu portresini kuş karakterinin yüzü yap; dokunarak/tıklayarak boruların arasından uç. Çarpışınca eklediğin Flappy ses kaydı çalar; rekorlar karaktere göre cihazda saklanır.
- **Beni Döv:** Tamamen oyun efekti olarak; altı komik alet, fotoğraf üstünde yumuşak gölgelendirmeli kansız morarma ve animasyonlu gözyaşları vardır. Tekrarlı dokunuşlarda 3. vuruşta kol, 4. vuruşta bacak, 5. vuruşta el ve ayak için çizgi film alçısı/sargıları görünür; oyun sakinleşince efektler yaklaşık 25 saniyede aşama aşama solar. Belirli dokunuşlarda ring sahnesi açılır. Beş özgün M4A kaydı rastgele çalınır; enerji azalınca sevgi kaydı devreye girer. Yapay seslendirme kullanılmaz.
- **Cansu’yu Kurtar:** Hikâyeli, üç bölümlü 2D platform macerası. Bölüm başlarında ara sahneler, kontrol noktalarında ise oyunu durdurmayan diyaloglar gösterilir. Ok tuşlarına kısa dokunuş koşu hamlesi verir, basılı tutmak sürekli koşturur; Zıpla düğmesi veya klavyedeki boşluk tuşuyla zıplanır. Kalpleri topla, zıplayan jel düşmanları aş ve Cansu’ya ulaş.
- **Bizim Hikâyemiz:** Tek telefonda sırayla oynanan çift kişilik macera. 50’den fazla soruluk havuzdan her tur farklı 10 soru gelir; ardından hafıza eşleştirme, kalp dokunma yarışı, birlikte oda tasarlama ve seçimli randevu finali oynanır. Oda bölümü; pencere, perdeler, koltuk, bitkiler, halı ve aydınlatması seçime göre değişen ayrıntılı bir SVG sahnesi gösterir. Randevu finalinde sahil gün batımı, ışıklı lunapark ve yıldızlı gece adım adım canlandırılır; sahnelerdeki animasyonlar ile renk havası seçimlerinize göre değişir.
- **Amiral Battı:** Aynı cihazda sırayla iki oyuncu oynar. Gemileri elle ya da rastgele yerleştirin; 8×8 tahtada atış yapın. Sıra geçerken tahta gizlenir, isabet ve galibiyet sayıları cihazda saklanır.

## Hemen aç

`index.html` dosyasına çift tıklayıp oyunu tarayıcıda açabilirsin. Bu kullanımda oyunlar çalışır ve tarayıcı izin verirse skorlar saklanır. Recep ve Cansu fotoğrafları ile altı ses kaydı proje içindeki `assets/` klasöründedir. Kurtarma oyununda ok tuşuna kısa dokunuş kısa bir koşu hamlesi verir; basılı tutarak da sürekli ilerleyebilirsin.

## PWA / çevrimdışı kullanım

Ana ekrana yükleme ve Service Worker önbelleği için siteyi HTTPS üzerinden (ör. GitHub Pages) veya `localhost` üzerinden aç. `file://` ile açınca tarayıcı Service Worker kurulumuna izin vermez. İlk çevrimiçi ziyaretten sonra uygulama dosyaları, fotoğraflar ve ses kayıtları çevrimdışı kullanım için önbelleğe alınır.

## Dosyalar

- `index.html` — Türkçe ana menü ve oyun ekranları
- `styles.css` — mobil öncelikli tema ve animasyonlar
- `couple.css` — Bizim Hikâyemiz arayüzü ve mobil mini oyun düzeni
- `polish.css` — detaylı oda ve randevu sahneleri, seçim önizlemeleri ve küçük ekran dokunmatik iyileştirmeleri
- `battleship.css` — deniz savaşı tahtası, gemi yerleşimi ve çizgi film efektleri
- `app.js` — oyun mantığı, skorlar, ses, titreşim ve kayıt
- `manifest.webmanifest`, `sw.js` — PWA ayarları ve çevrimdışı önbellek
- `assets/` — Recep ve Cansu'nun yerel fotoğrafları, uygulama simgeleri ve yedek karakter portreleri

Skor ve sayaç kayıtları yalnızca bu cihazın `localStorage` alanında tutulur.
