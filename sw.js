/* 讓網頁沒訊號也能打開。
   網頁本身：有網路就抓最新版；沒網路，或 3 秒還沒回應，就用上次存好的。
   字型：存過就直接用存好的。
   之後改 index.html 不用動這個檔案；換圖示時才要把 PAGE 的 v1 改成 v2。 */
var PAGE = 'tokyo2027-page-v1', FONT = 'tokyo2027-font-v1';
var HOME = self.registration.scope;
var FILES = [HOME, 'manifest.webmanifest', 'icon-192.png', 'icon-512.png', 'apple-touch-icon.png'];

self.addEventListener('install', function(e){
  self.skipWaiting();
  e.waitUntil(caches.open(PAGE).then(function(c){
    return c.addAll(FILES.map(function(f){ return new Request(f, {cache:'reload'}); }));
  }));
});

self.addEventListener('activate', function(e){
  e.waitUntil(caches.keys().then(function(keys){
    return Promise.all(keys.map(function(k){ // 只清自己的舊檔
      if (/^tokyo2027-(page|font)-/.test(k) && k !== PAGE && k !== FONT) return caches.delete(k);
    }));
  }).then(function(){ return self.clients.claim(); }));
});

self.addEventListener('fetch', function(e){
  var url = new URL(e.request.url), path = url.origin + url.pathname;
  if (e.request.method !== 'GET') return;
  if (e.request.mode === 'navigate') {
    if (path === HOME || path === HOME + 'index.html') openPage(e);
  }
  else if (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') {
    e.respondWith(caches.open(FONT).then(function(c){ return keep(c, e.request.url); }).catch(function(){ return fetch(e.request); }));
  }
  else if (path.indexOf(HOME) === 0) {
    e.respondWith(caches.open(PAGE).then(function(c){ return c.match(path); }).then(function(r){ return r || fetch(e.request); }));
  }
});

function openPage(e){
  var net = fetch(HOME, {cache:'no-cache'}).then(function(r){
    if (!r.ok) return r;
    var copy = r.clone();
    return caches.open(PAGE).then(function(c){ return c.put(HOME, copy); }).then(function(){ return r; }, function(){ return r; });
  });
  e.waitUntil(net.catch(function(){}));
  e.respondWith(caches.open(PAGE).then(function(c){ return c.match(HOME); }).then(function(old){
    if (!old) return net;
    var slow = new Promise(function(done){ setTimeout(function(){ done(old); }, 3000); });
    return Promise.race([net.then(function(r){ return r.ok ? r : old; }, function(){ return old; }), slow]);
  }));
}

// 有存過就用存的，沒有就下載並存起來
function keep(cache, url){
  return cache.match(url, {ignoreVary:true}).then(function(hit){
    return hit || fetch(url).then(function(r){
      if (!r.ok) return r;
      return cache.put(url, r.clone()).then(function(){ return r; }, function(){ return r; });
    });
  });
}

// 網頁開好後，把內文用得到的字型先存起來（約 1.4 MB，只需一次）
self.addEventListener('message', function(e){
  if (e.data !== 'save') return;
  e.waitUntil(saveFonts().catch(function(){}).then(function(){
    return caches.open(PAGE).then(function(c){ return c.match(HOME); });
  }).then(function(page){ if (page && e.source) e.source.postMessage('saved'); }));
});
function saveFonts(){
  return Promise.all([caches.open(PAGE), caches.open(FONT)]).then(function(c){
    return c[0].match(HOME).then(function(r){ return r.text(); }).then(function(html){
      var link = /https:\/\/fonts\.googleapis\.com\/css2[^"]+/.exec(html);
      if (!link) return;
      var used = Array.from(new Set(html)).map(function(ch){ return ch.codePointAt(0); });
      return keep(c[1], link[0]).then(function(r){ return r.text(); }).then(function(css){
        return Promise.all(css.split('@font-face').map(function(face){
          var src = /url\((.*?)\)/.exec(face), range = /unicode-range:([^;}]+)/.exec(face);
          if (!src) return;
          var hit = !range || range[1].split(',').some(function(part){
            var ab = part.trim().slice(2).split('-').map(function(x){ return parseInt(x, 16); });
            return used.some(function(n){ return n >= ab[0] && n <= (ab.length > 1 ? ab[1] : ab[0]); });
          });
          if (hit) return keep(c[1], src[1]).catch(function(){});
        }));
      });
    });
  });
}
