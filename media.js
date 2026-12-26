/* Inside Out — media: camera, photo shrinking, GPS. Classic script (window.IOMedia). */
(function (root) {
  'use strict';

  var MAX_SIDE = 1600, QUALITY = 0.82;
  var VIDEO_WARN_MB = 150;
  var lastFix = null;

  // Start a GPS read early (when a step opens) so it is ready when the photo is taken.
  function warmGps() {
    if (!navigator.geolocation) return;
    navigator.geolocation.getCurrentPosition(function (p) {
      lastFix = { lat: +p.coords.latitude.toFixed(6), lng: +p.coords.longitude.toFixed(6), acc: Math.round(p.coords.accuracy), at: Date.now() };
    }, function () {}, { enableHighAccuracy: true, timeout: 15000, maximumAge: 120000 });
  }
  function gps() { return lastFix && Date.now() - lastFix.at < 10 * 60 * 1000 ? lastFix : null; }

  // Open the camera. Resolves with a File, or null if cancelled.
  function pick(kind, library) {
    return new Promise(function (resolve) {
      var input = document.getElementById(kind === 'video' ? 'cam-video' : library ? 'library-photo' : 'cam-photo');
      input.value = '';
      input.onchange = function () { resolve(input.files && input.files[0] || null); };
      // Some browsers never fire change on cancel; the promise just stays pending, which is harmless.
      input.click();
    });
  }

  function loadImage(file) {
    if (root.createImageBitmap) {
      return createImageBitmap(file, { imageOrientation: 'from-image' }).catch(function () { return viaImg(file); });
    }
    return viaImg(file);
  }
  function viaImg(file) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(file), img = new Image();
      img.onload = function () { URL.revokeObjectURL(url); resolve(img); };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('Could not read that photo')); };
      img.src = url;
    });
  }

  // Shrink a photo to about 1600 px on the long side as a JPEG (fast uploads, small storage).
  function shrinkPhoto(file) {
    return loadImage(file).then(function (img) {
      var w = img.naturalWidth || img.width, h = img.naturalHeight || img.height, s = Math.min(1, MAX_SIDE / Math.max(w, h));
      if (!w || !h) throw new Error('Invalid photo dimensions');
      var c = document.createElement('canvas');
      c.width = Math.round(w * s); c.height = Math.round(h * s);
      var ctx=c.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,c.width,c.height);
      try { ctx.drawImage(img, 0, 0, c.width, c.height); } finally { if(img.close)img.close(); }
      return new Promise(function (resolve,reject) { c.toBlob(function (b) { if(b&&b.size&&b.type==='image/jpeg')resolve(b);else reject(new Error('JPEG conversion failed')); }, 'image/jpeg', QUALITY); });
    }).catch(function () { throw new Error('This photo cannot be converted on this device. Choose a JPEG or PNG, or export the HEIC/HEIF photo as JPEG and try again. No proof was added.'); });
  }

  function videoTooBig(file) { return file.size > VIDEO_WARN_MB * 1024 * 1024; }

  root.IOMedia = { warmGps: warmGps, gps: gps, pick: pick, shrinkPhoto: shrinkPhoto, videoTooBig: videoTooBig, VIDEO_WARN_MB: VIDEO_WARN_MB };
})(window);
