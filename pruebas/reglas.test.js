// Pruebas de las reglas del sitio y del script de Google.
// Uso, desde la carpeta del repositorio:  node pruebas/reglas.test.js
// No consulta ninguna fuente: carga el código con un navegador simulado y revisa las cuentas.
const fs = require('fs'), path = require('path'), vm = require('vm'), assert = require('assert');
const raiz = path.join(__dirname, '..');
let ok = 0;
const prueba = (nombre, f) => { f(); ok++; console.log('bien  ' + nombre); };

/* ---------- sitio ---------- */
// Elemento simulado: acepta cualquier uso sin hacer nada.
const nada = new Proxy(function () {}, {
  get: (t, p) => p === Symbol.iterator ? function* () {} : p === Symbol.toPrimitive ? () => '' : p === 'length' ? 0 : nada,
  apply: () => nada, set: () => true
});
const html = fs.readFileSync(path.join(raiz, 'index.html'), 'utf8');
const codigo = /<script>\n([\s\S]*)<\/script>/.exec(html)[1];
const elementos = {};   // elementos de la página que una prueba quiere mirar
const sitio = vm.createContext({
  document: { getElementById: id => elementos[id] || nada, querySelectorAll: () => [], addEventListener() {}, hidden: false },
  addEventListener() {}, location: { hash: '' }, matchMedia: () => ({ matches: false }), performance: { now: () => 0 },
  requestAnimationFrame() {}, cancelAnimationFrame() {}, setInterval() {}, setTimeout() {}, clearTimeout() {},
  fetch: () => Promise.reject(new Error('sin red')), localStorage: { getItem: () => null, setItem() {} },
  AbortController, Intl, console, Promise, JSON, Math, Date, Number, String, Array, Map, Error
});
vm.runInContext(codigo, sitio);
const S = c => vm.runInContext(c, sitio);

prueba('correo de contacto: no está escrito en el HTML y se arma al cargar', () => {
  assert.ok(!html.includes('marianoavalos.tech@'), 'el correo no tiene que estar escrito tal cual');
  const a = {}; elementos.correo = a; S('armarCorreo()'); delete elementos.correo;
  assert.strictEqual(a.textContent, 'marianoavalos.tech@gmail.com');
  assert.ok(a.href.startsWith('mailto:marianoavalos.tech@gmail.com?subject='));
});

prueba('instalar app: archivo de instalación, íconos y botón solo cuando el navegador lo ofrece', () => {
  const man = JSON.parse(fs.readFileSync(path.join(raiz, 'manifest.webmanifest'), 'utf8'));
  assert.strictEqual(man.short_name, 'Ríos y Clima'); assert.strictEqual(man.display, 'standalone'); assert.strictEqual(man.start_url, '/');
  const tam = f => { const b = fs.readFileSync(path.join(raiz, f)); assert.strictEqual(b.toString('latin1', 1, 4), 'PNG', f); return b.readUInt32BE(16) + 'x' + b.readUInt32BE(20); };
  for (const i of man.icons) assert.strictEqual(tam(i.src), i.sizes, i.src);
  for (const t of ['192x192 any', '512x512 any', '512x512 maskable']) assert.ok(man.icons.some(i => i.sizes + ' ' + i.purpose === t), 'falta ícono ' + t);
  assert.strictEqual(tam('iconos/icono-apple-180.png'), '180x180');
  assert.ok(html.includes('<link rel="manifest" href="manifest.webmanifest">') && html.includes('<link rel="apple-touch-icon" href="iconos/icono-apple-180.png">'));
  const toml = fs.readFileSync(path.join(raiz, 'netlify.toml'), 'utf8');
  assert.ok(toml.includes("manifest-src 'self'"), 'la regla del navegador tiene que dejar leer el archivo de instalación');
  assert.ok(html.includes('@media screen and (hover:hover) and (pointer:fine){html:not(.emb) #instalar,html:not(.emb) #instalar[hidden]{display:none!important}}'), 'Instalar app y Compartir no se ven en la computadora');
  assert.ok(/\.emb \.instalar\{display:none!important\}/.test(html) && /@media print\{\.instalar\{display:none!important\}\}/.test(html), 'nunca en el portal ni al imprimir');
  // Dos service workers: el de los avisos (5/11/2026), con alcance propio que no cubre ninguna página, sin "fetch" y sin guardar nada,
  // y la copia guardada (18/11/2026), que pide siempre primero a internet (ver su prueba). La página no guarda nada por su cuenta.
  assert.ok(!/caches\./.test(codigo) && (codigo.match(/serviceWorker\.register\(/g) || []).length === 2 && codigo.includes("navigator.serviceWorker.register('/avisos-sw.js',{scope:'/avisos-sw/'})") && codigo.includes("navigator.serviceWorker.register('/copia-sw.js',{scope:'/'})"), 'solo los dos service workers conocidos');
  const sw = fs.readFileSync(path.join(raiz, 'avisos-sw.js'), 'utf8');
  assert.ok(!/addEventListener\(\s*'fetch'|onfetch|caches\.|importScripts|fetch\(/.test(sw), 'el service worker de avisos no intercepta pedidos, no guarda nada ni carga código de afuera');
  // armado: sin ofrecimiento del navegador no se ve nada; con el ofrecimiento aparece el botón y al tocarlo pide instalar
  const ev = {}, evBtn = {}, caja = { hidden: true }, btn = { hidden: true, at: {}, setAttribute(k, v) { this.at[k] = v }, addEventListener: (t, f) => { evBtn[t] = f } }, ios = { hidden: true };
  const donde = { innerHTML: 'en la barra de Safari' }, abrir = { hidden: true };
  Object.assign(elementos, { instalar: caja, btnInstalar: btn, instIos: ios, instIosDonde: donde, instIosAbrir: abrir });
  const antes = sitio.addEventListener; sitio.addEventListener = (t, f) => { ev[t] = f };
  try {
    S('instalarApp()');
    assert.ok(caja.hidden && btn.hidden && ios.hidden, 'sin ofrecimiento no se muestra nada');
    let pidio = false, frenado = false;
    ev.beforeinstallprompt({ preventDefault: () => { frenado = true }, prompt: () => { pidio = true }, userChoice: Promise.resolve({ outcome: 'accepted' }) });
    assert.ok(frenado && !btn.hidden && !caja.hidden && ios.hidden, 'con ofrecimiento aparece el botón');
    evBtn.click(); assert.ok(pidio, 'el botón pide instalar');
    ev.appinstalled(); assert.ok(caja.hidden, 'instalada, se oculta');
    // iPhone: el mismo botón abre y cierra los pasos (Apple no deja instalar desde la página)
    caja.hidden = btn.hidden = ios.hidden = true; sitio.navigator = { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Version/18.0 Mobile Safari/604.1' };
    S('instalarApp()'); assert.ok(!btn.hidden && !caja.hidden && ios.hidden && btn.at['aria-expanded'] === 'false', 'en iPhone, el botón con los pasos cerrados');
    assert.ok(abrir.hidden && donde.innerHTML.includes('Safari'), 'en Safari no hace falta abrir otro navegador');
    evBtn.click(); assert.ok(!ios.hidden && btn.at['aria-expanded'] === 'true', 'al tocarlo se ven los pasos');
    evBtn.click(); assert.ok(ios.hidden && btn.at['aria-expanded'] === 'false', 'al tocarlo otra vez se cierran');
    assert.ok(/Agregar a pantalla de inicio<\/strong> o <strong>Agregar a inicio/.test(html) && html.includes('<strong>⋯</strong>'), 'los pasos nombran las dos formas de la opción y el menú ⋯');
    // Chrome en iPhone: Compartir del navegador; con iOS anterior a 16.4, primero abrir en Safari
    caja.hidden = btn.hidden = ios.hidden = true; sitio.navigator = { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) CriOS/130.0 Mobile/15E148 Safari/604.1' };
    S('instalarApp()'); assert.ok(abrir.hidden && donde.innerHTML.includes('Chrome'), 'Chrome con iOS 17: desde el mismo Chrome');
    sitio.navigator = { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 16_3 like Mac OS X) CriOS/120.0 Mobile/15E148 Safari/604.1' };
    S('instalarApp()'); assert.ok(!abrir.hidden && donde.innerHTML.includes('Safari'), 'Chrome con iOS 16.3: abrir en Safari');
    // abierto desde el ícono: nada
    caja.hidden = ios.hidden = true; sitio.navigator.standalone = true;
    S('instalarApp()'); assert.ok(caja.hidden && ios.hidden, 'abierto como app no se ofrece');
  } finally { sitio.addEventListener = antes; delete sitio.navigator; delete elementos.instalar; delete elementos.btnInstalar; delete elementos.instIos; delete elementos.instIosDonde; delete elementos.instIosAbrir; }
});

prueba('portal: "Instalar app" abre el sitio en una pestaña nueva listo para instalar; en la computadora no hay enlace', () => {
  assert.ok(!html.includes('Abrir en una pestaña nueva'), 'el enlace viejo ya no está');
  assert.ok(html.includes('<p class="solo-emb embInst"><a class="btn btnInst" id="aInstEmb" href="https://panel-alertas-chaco.netlify.app/?instalar=1" target="_blank" rel="noopener"><img src="icono.svg" alt="" width="28" height="28">Instalar app</a></p>'), 'enlace del portal');
  assert.ok(html.includes('@media screen and (hover:hover) and (pointer:fine){.emb .embInst{display:none!important}}') && html.includes('@media print{.embInst{display:none!important}}'), 'en la computadora y al imprimir no se ve');
  const ev = {}, evBtn = {}, tiempos = [], clases = [];
  const caja = { hidden: true }, ios = { hidden: true }, aviso = { hidden: true };
  const btn = { hidden: true, at: {}, classList: { add: c => clases.push(c) }, setAttribute(k, v) { this.at[k] = v }, addEventListener: (t, f) => { evBtn[t] = f } };
  Object.assign(elementos, { instalar: caja, btnInstalar: btn, instIos: ios, instAviso: aviso, instIosDonde: { innerHTML: '' }, instIosAbrir: { hidden: true } });
  const antes = { a: sitio.addEventListener, t: sitio.setTimeout, l: sitio.location };
  sitio.addEventListener = (t, f) => { ev[t] = f }; sitio.setTimeout = (f, ms) => tiempos.push([f, ms]);
  try {
    // Android: llega con ?instalar=1 y el navegador ofrece instalar: botón resaltado, sin la línea de ayuda
    sitio.location = { search: '?instalar=1', hash: '', pathname: '/' }; sitio.navigator = { userAgent: 'Mozilla/5.0 (Linux; Android 14) Chrome/130.0 Mobile' };
    S('instalarApp()');
    assert.strictEqual(tiempos.length, 1); assert.strictEqual(tiempos[0][1], 5000);
    let pidio = false;
    ev.beforeinstallprompt({ preventDefault() {}, prompt: () => { pidio = true }, userChoice: Promise.resolve({}) });
    assert.ok(!btn.hidden && clases.includes('resalta'), 'botón resaltado'); tiempos[0][0](); assert.ok(aviso.hidden, 'con ofrecimiento no hace falta la ayuda');
    evBtn.click(); assert.ok(pidio, 'un toque y pregunta el teléfono');
    // Android sin ofrecimiento (ya instalada o navegador sin el aviso): a los 5 s, la línea con qué hacer
    tiempos.length = 0; caja.hidden = btn.hidden = aviso.hidden = true; S('instalarApp()'); tiempos[0][0]();
    assert.ok(!aviso.hidden && !caja.hidden, 'sin ofrecimiento, la ayuda');
    // iPhone: los pasos ya abiertos
    caja.hidden = btn.hidden = ios.hidden = true; sitio.navigator = { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Version/18.0 Mobile Safari/604.1' };
    S('instalarApp()'); assert.ok(!ios.hidden && !caja.hidden && btn.at['aria-expanded'] === 'true', 'en iPhone, pasos abiertos');
    // sin ?instalar=1, todo como siempre
    caja.hidden = btn.hidden = ios.hidden = true; sitio.location = { search: '', hash: '', pathname: '/' };
    S('instalarApp()'); assert.ok(ios.hidden && btn.at['aria-expanded'] === 'false', 'sin el pedido, pasos cerrados');
  } finally { sitio.addEventListener = antes.a; sitio.setTimeout = antes.t; sitio.location = antes.l; delete sitio.navigator; for (const k of ['instalar', 'btnInstalar', 'instIos', 'instAviso', 'instIosDonde', 'instIosAbrir']) delete elementos[k]; }
});

prueba('contador de visitas: GoatCounter con una imagen de 1 píxel, solo el conteo, sin cargar código de afuera', () => {
  const toml = fs.readFileSync(path.join(raiz, 'netlify.toml'), 'utf8');
  const csp = /Content-Security-Policy = "([^"]+)"/.exec(toml)[1];
  const regla = n => (new RegExp(n + ' ([^;]+)').exec(csp) || [, ''])[1];
  assert.ok(regla('img-src').includes('https://riosyclimachaco.goatcounter.com'), 'la imagen del contador tiene que estar permitida');
  assert.ok(!regla('script-src').includes('goatcounter') && !regla('connect-src').includes('goatcounter'), 'no se carga su código ni se conecta de otra forma');
  assert.ok(!/<script[^>]+src=/.test(html), 'ningún script de afuera');
  assert.ok(/Privacidad:<\/b>[^]*?GoatCounter<\/a>, sin cookies ni datos de quien visita\./.test(html) && /a GoatCounter, solo para sumar la visita[.;]/.test(html), 'Privacidad lo cuenta');
  const pedidos = [];
  const antes = { location: sitio.location };
  Object.assign(sitio, {
    location: { protocol: 'https:', hash: '' }, screen: { width: 390, height: 844 }, devicePixelRatio: 3, URLSearchParams, URL,
    Image: class { set src(u) { pedidos.push(new URL(u)) } }
  });
  sitio.document.referrer = 'https://l.facebook.com/l.php?u=algo&fbclid=123'; sitio.document.title = 'Ríos y Clima del Chaco';
  try {
    S('contarVisita()');
    assert.strictEqual(pedidos.length, 1);
    const v = pedidos[0];
    assert.strictEqual(v.origin + v.pathname, 'https://riosyclimachaco.goatcounter.com/count');
    assert.strictEqual(v.searchParams.get('p'), '/'); assert.ok(!v.searchParams.has('e'));
    assert.deepStrictEqual([...v.searchParams.keys()].sort(), ['p', 'rnd'], 'solo el conteo: sin título, de dónde se llegó ni pantalla');
    S("contador('instalar-app-boton',true)");
    assert.strictEqual(pedidos[1].searchParams.get('e'), 'true'); assert.strictEqual(pedidos[1].searchParams.get('p'), 'instalar-app-boton');
    sitio.location = { protocol: 'file:', hash: '' }; S('contarVisita()');
    assert.strictEqual(pedidos.length, 2, 'fuera del sitio publicado no cuenta');
  } finally {
    sitio.location = antes.location; for (const k of ['screen', 'devicePixelRatio', 'URLSearchParams', 'URL', 'Image']) delete sitio[k];
    delete sitio.document.referrer; delete sitio.document.title;
  }
});

prueba('Hidroalerta Vilelas: enlace en el detalle de Puerto Vilelas y debajo del río, sin pedirle datos', () => {
  const v = S('VILELAS');
  assert.ok(v.includes('href="https://hidrometro.concejovilelas.com/#publica"') && v.includes('rel="noopener"'));
  assert.ok(/m\[0\]==='Puerto Vilelas'\?'<p>[^']*'\+VILELAS/.test(codigo), 'falta en el detalle del municipio');
  assert.ok(/\+RIO_LEER\(\)\+lineaYacy\(\)\n\s*\+'<p class="meta">[^']*'\+VILELAS/.test(codigo), 'falta debajo del río');
  assert.ok(!/fetch\([^)]*concejovilelas/.test(codigo), 'la página no le pide datos');
});

prueba('lluvia hora por hora: colores nuevos, nubes tenues, tira de barritas y ¿Cuándo llueve en…?', () => {
  // Colores de la escala, iguales en el mapa y en la leyenda
  const esc = JSON.parse(S('JSON.stringify(ESCALA)'));
  assert.deepStrictEqual(esc.map(e => e[1]), ['#bfe6ff', '#6cb8f0', '#2f7fe0', '#2b3fb0', '#9b1fa8']);
  for (const [, c] of esc) assert.ok(html.includes('<i style="background:' + c + '"></i>'), 'la leyenda usa ' + c);
  // Nubes previstas: más tenues y sin las muy finitas
  S("A.tono=[86,105,111]");
  assert.strictEqual(S('colorNube(2)'), null, 'nube muy finita: no se dibuja');
  assert.strictEqual(S('colorNube(10)[3]'), 60, 'cielo cubierto: la mitad de fuerte que antes (140)');
  // Grilla de prueba: lluvia solo cerca de Resistencia, mañana de 9 a 12 h (con 1 hora seca a las 11) y una tormenta a las 10
  S(`hoy='2026-10-20';(()=>{const nlat=13,nlon=16,n=72,p=[],nube=[];for(let i=0;i<nlat*nlon;i++){p.push(new Array(n).fill(0));nube.push(new Array(n).fill(0))}
    const g={lat0:-23,lon0:-64.7,paso:0.5,nlat,nlon,h0:'2026-10-19T00:00',n,p,nube,torm:[]};
    const pt=vecinos(g,-27.45,-58.99);for(const q of pt){p[q][57]=40;p[q][58]=120;p[q][60]=30}g.torm.push([58,[...pt][0]]);A.g=g})()`);
  const tira = JSON.parse(S('JSON.stringify(tiraValores(A.g))'));
  assert.strictEqual(tira.length, 72);
  assert.ok(tira[58] >= 100 && tira[0] === 0, 'la barrita de mañana 10 h es la más alta; ayer, sin lluvia');
  // desde el 13/11/2026 la localidad es el número del municipio (los 70), no de las 6 ciudades
  const IR = S("GEO.mun.findIndex(m=>m[0]==='Resistencia')"), IC = S("GEO.mun.findIndex(m=>m[0]==='Charata')");
  const r = JSON.parse(S('JSON.stringify(resumenLoc(A.g,' + IR + ',38))'));
  assert.strictEqual(r.txt, 'En Resistencia se espera lluvia mañana, a ratos entre las 9 h y las 13 h. Lo más fuerte: unos 12 mm en una hora, a las 10 h. En total, unos 19 mm de acá a mañana a la noche. Con tormentas previstas en la zona.');
  assert.strictEqual(r.pico, 58, 'al elegir la localidad, el mapa va a la hora más fuerte');
  assert.strictEqual(JSON.parse(S('JSON.stringify(resumenLoc(A.g,' + IR + ',62))')).txt, 'En Resistencia no se espera lluvia de acá a mañana a la noche.');
  assert.strictEqual(JSON.parse(S('JSON.stringify(resumenLoc(A.g,' + IC + ',38))')).txt, 'En Charata no se espera lluvia de acá a mañana a la noche.', 'lejos de la lluvia');
  // Barritas de la localidad elegida (21/10): Resistencia, con su lluvia; Charata, sin lluvia; "Todo el Chaco" (-1), lo más fuerte de la provincia
  const tR = JSON.parse(S('JSON.stringify(tiraValores(A.g,' + IR + '))')), tC = JSON.parse(S('JSON.stringify(tiraValores(A.g,' + IC + '))')), tT = JSON.parse(S('JSON.stringify(tiraValores(A.g,-1))'));
  assert.ok(tR[58] >= 100 && tR[0] === 0 && tC.every(v => v === 0) && tT[58] === tira[58], 'las barritas siguen a la localidad elegida');
  assert.ok(html.includes('<div id="aLocs"><label for="aLoc">Lluvia en</label><select id="aLoc"></select></div>') && html.includes(`'<option value="-1">Todo el Chaco</option>'
    +GEO.mun.map((m,i)=>i).sort(`), 'lista desplegable "Lluvia en", con "Todo el Chaco" primero (21/10)');
  const pa = html.indexOf('<div class="aPanel">'), lo = html.indexOf('<div id="aLocs">'), ba = html.indexOf('<div class="aBarra">');
  assert.ok(pa > 0 && pa < lo && lo < ba, 'la lista va adentro del reproductor, justo arriba de las barritas');
  // Las barritas muestran un solo día (21/10): 24 horas, el día de la hora elegida; el control de la hora va de la primera a la última hora de ese día
  assert.deepStrictEqual(JSON.parse(S("JSON.stringify(ventanaDia(A.g,'2026-10-21'))")), [48, 71], 'mañana: de la hora 48 a la 71');
  assert.deepStrictEqual(JSON.parse(S("JSON.stringify(ventanaDia(A.g,'2026-10-20'))")), [24, 47], 'hoy: de la 24 a la 47');
  const eL = html.slice(html.indexOf('function elegirLoc('), html.indexOf('function parar('));
  assert.ok(eL.indexOf('seguro(pintarTira)') > 0 && eL.indexOf('seguro(pintarTira)') < eL.indexOf("if(A.loc<0)"), 'al cambiar de localidad (también a "Todo el Chaco") se redibujan las barritas');
  // todo el Chaco (13/11/2026): en cuántos municipios llueve y dónde lo más fuerte
  assert.ok(/^Se espera lluvia en \d+ de los 70 municipios de acá a mañana a la noche\. Lo más fuerte: unos 12 mm en una hora en .+, mañana a las 10 h\. Elegí una localidad para ver la suya\.$/.test(S('resumenChaco(A.g,38)')), 'frase de todo el Chaco');
  assert.strictEqual(S('resumenChaco(A.g,62)'), 'En el Chaco no se espera lluvia de acá a mañana a la noche.');
  // la barra va a la primera hora con lluvia de acá en adelante (13/11/2026)
  { const fn = html.slice(html.indexOf('function irPrimera(){'), html.indexOf('function tiraValores('));
    assert.ok(fn.includes('if(v[ka]>=LLUEVE)return;') && fn.includes('for(let k=ka+1;k<g.n;k++)if(v[k]>=LLUEVE){parar();mostrar(k);return}') && html.includes('if(nuevo&&!A.aMano)irPrimera();'), 'al abrir, la barra salta a la primera hora con lluvia'); }
  assert.ok(html.includes('function autoLoc(){return miLocGuardada()}') && html.includes("$('aLoc').addEventListener('change',e=>{A.aMano=true;"), 'elección automática: tu localidad, salvo que se elija otra a mano (13/11/2026)');
  S('A.g.p.forEach(x=>{x[57]=0;x[60]=0;x[58]=Math.min(x[58],6)})');
  assert.strictEqual(JSON.parse(S('JSON.stringify(resumenLoc(A.g,' + IR + ',38))')).txt, 'En Resistencia se espera lluvia débil mañana a las 10 h. Con tormentas previstas en la zona.');
  S('A.g=null');
  // El texto largo va en un desplegable; a la vista queda una línea
  assert.ok(html.includes('<details class="det" id="d-anim"><summary>¿Qué muestra este mapa?</summary>\n      <p class="meta">No es un radar: la lluvia es una estimación del modelo de pronóstico,'));
  assert.ok(html.includes('<div id="aTira"></div>') && html.includes('<select id="aLoc">'), 'tira y lista de localidades en la sección');
});

prueba('lluvia hora por hora integrada (20/10): mapa primero, las barritas son el deslizador, controles en un renglón; "Lluvia por hora" y "Datos y Acerca" en los índices', () => {
  const a0 = html.indexOf('<h2 id="t-anim">'), sec = html.slice(a0, html.indexOf('</section>', a0));
  assert.ok(!html.includes('aTiraTxt'), 'sin la aclaración de las barritas a la vista');
  assert.ok(sec.indexOf('id="aEtq"') < sec.indexOf('id="anim"') && sec.indexOf('id="anim"') < sec.indexOf('id="aPlay"'), 'la hora y el mapa primero; los controles debajo');
  assert.ok(sec.includes('<div class="aBarra"><div class="aReloj"') && sec.includes('</div><div id="aTira"></div><input type="range" id="aHora"'), 'el control de hora va encima de las barritas');
  assert.ok(html.includes('.aBarra input[type=range]{position:absolute;left:0;top:0;width:100%;height:130px;margin:0;opacity:0;'), 'invisible, sobre la tira y el reloj, y anda con las flechas');
  assert.ok(sec.includes('Tocá o arrastrá sobre las barritas para ver esa hora en el mapa'), 'la explicación pasa al desplegable');
  assert.ok(html.includes('.animCuerpo{display:grid;grid-template-columns:minmax(0,1.35fr) minmax(300px,1fr)'), 'en la computadora, el mapa al lado de los controles');
  assert.ok(html.includes('aria-label="Reproducir" title="Reproducir">▶</button>') && codigo.includes("$('aPlay').setAttribute('aria-label','Pausa')"), 'botón redondo que dice qué hace');
  assert.ok(codigo.includes('hh=hDe(t);') && !/[^.]F_HH\.format\(t\)\+' h/.test(codigo), 'la etiqueta del mapa y las barritas usan la hora sin cero');
  assert.strictEqual(S("hDe(new Date('2026-10-21T08:00:00Z'))"), '5', 'la hora sin cero adelante, como en el resto del sitio');
  const l0 = html.indexOf('id="lado"'), lado = html.slice(l0, html.indexOf('</nav>', l0));
  assert.ok(lado.includes('<a href="#t-anim"><span class="ladoIco" aria-hidden="true">🕒</span><span class="ladoTx">Lluvia por hora<') && lado.includes('<a href="#t-fuentes"><span class="ladoIco" aria-hidden="true">ℹ️</span><span class="ladoTx">Datos y Acerca<'), 'índice lateral');
  assert.ok(html.includes('<a href="#t-otros">Paraguay y Bermejo</a><a href="#t-anim">Lluvia por hora</a><a href="#t-nino">El Niño</a><a href="#t-fuentes">Datos y Acerca</a>'), 'índice de arriba');
  assert.ok(html.includes('@media (max-height:740px){.lado .ladoIco{width:26px;height:26px;font-size:.85rem}.lado a{padding-block:2px}'), 'menú un poco más apretado en notebooks, para que entren los 11 renglones');
});

prueba('mapa y lluvia hora por hora más fáciles de usar (21/10): botones de colores pegados al mapa, barritas más altas, "No es un radar" en el desplegable', () => {
  const m = html.indexOf('<div id="mapa"></div>'), l = html.indexOf('<div class="leyenda">'), i = html.indexOf('<div id="mInfo"');
  assert.ok(m > 0 && m < l && l < i, 'los botones de colores van entre el mapa y la lista de municipios, así una lista larga no los empuja');
  assert.ok(html.includes('#aTira svg{display:block;width:100%;height:100px;') && html.includes('vals=todas.slice(k0,k1+1),W=10,H=96;'), 'barritas de 100 px, con la cuenta en el mismo alto, de un solo día');
  const mo = html.slice(html.indexOf('function mostrar(k){'), html.indexOf('function mostrar(k){') + 600);
  assert.ok(mo.includes('if(A.ver!==dia){A.ver=dia;seguro(pintarTira)}'), 'al pasar a otro día (botones o reproducir) se dibujan las barritas de ese día');
  const e = html.indexOf('<div class="escLeg"'), d = html.indexOf('<details class="det" id="d-anim">');
  assert.ok(e > 0 && d > e && !html.includes('d-anim-col') && !html.includes('\n    <p class="meta">No es un radar'), 'la barra de colores a la vista; "No es un radar" ya no va suelto');
});
prueba('lluvia hora por hora: leyenda de colores con los cortes en mm y barritas más claras (20/10)', () => {
  const l0 = html.indexOf('<div class="escLeg"'), ley = html.slice(l0, html.indexOf('</div>', l0));
  assert.ok(l0 > 0 && ley.includes('<span class="escT">Lluvia en una hora</span><span class="escE">finita</span>') && ley.includes('<span class="escE">fuerte</span>'), 'título y las dos puntas en palabras');
  assert.ok(ley.includes('<b style="left:20%">1</b><b style="left:40%">3</b><b style="left:60%">7</b><b style="left:80%">15 mm</b>'), 'números en los cortes');
  const colores = [...ley.matchAll(/<i style="background:(#[0-9a-f]{6})"><\/i>/g)].map(m => m[1]);
  assert.deepStrictEqual(colores, JSON.parse(S('JSON.stringify(ESCALA.map(e=>e[1]))')), 'los mismos colores que el mapa y las barritas');
  assert.ok(ley.includes('<i class="torm"></i>tormenta prevista') && ley.includes('<i class="nube"></i>nubes') && /aria-label="Colores de la lluvia en una hora: [^"]+"/.test(ley), 'tormenta, nubes y la lectura para el lector de pantalla');
  const c = html.slice(html.indexOf('function pintarTira(){'), html.indexOf('function marcarTira('));
  assert.ok(c.includes('fill="var(--acento)" fill-opacity=".13"/>') && !c.includes('stroke="var(--acento)"') && !c.includes('stroke-dasharray'), 'hora elegida con una franja suave, sin borde; "ahora" con línea lisa');
  assert.ok(c.includes("const h=alto(v);if(!h)return;") && c.includes('class="tMax"') && c.includes('vm>=10?'), 'sin lluvia no se dibuja; la más alta lleva sus mm desde 1 mm');
  assert.ok(html.includes('seguro(ubicarAhora);'), '"ahora" busca lugar en el renglón de los días');
});

prueba('lluvia hora por hora: relojito arriba de la barrita elegida, con la aguja y el número de la hora', () => {
  assert.ok(html.includes('<div class="aBarra"><div class="aReloj" id="aReloj" aria-hidden="true"><span hidden>') && html.includes('<path class="rH" d="M8 8V4.9"'), 'reloj encima de la tira, oculto para el lector de pantalla');
  assert.ok(html.includes('left:clamp(0px,calc(var(--x,0%) - 29px),calc(100% - 58px))') && html.includes('@media (prefers-reduced-motion:reduce){.aReloj span,.aReloj .punta{transition:none}}'), 'no se sale de los bordes; sin movimiento si la persona lo pidió');
  const x = {}, hand = { setAttribute: (k, v) => { hand[k] = v; } }, num = {}, caja = { hidden: true }, punta = { hidden: true };
  elementos.aReloj = { style: { setProperty: (k, v) => { x[k] = v; } }, querySelector: q => ({ span: caja, '.punta': punta, '.rH': hand, b: num })[q] };
  S("A.g={n:72,h0:'2026-10-19T00'}");
  S('marcarTira(38)');   // 20/10 a las 14 h
  assert.strictEqual(num.textContent, '14 h');
  assert.strictEqual(hand.transform, 'rotate(60 8 8)', 'aguja en las 2');
  assert.strictEqual(x['--x'], '53.47%', 'en el medio de la barrita 38 de 72');
  assert.ok(!caja.hidden && !punta.hidden);
  S('marcarTira(24)'); assert.strictEqual(num.textContent, '0 h'); assert.strictEqual(hand.transform, 'rotate(0 8 8)');
  S('A.g=null'); delete elementos.aReloj;
});

prueba('renglón del río en el semáforo: cuánto pasó el nivel, en centímetros, como la sección del río', () => {
  assert.strictEqual(S('pasoNivel(7.13,NIVEL)'), '63 cm arriba del nivel de evacuación (6,50 m)');
  assert.strictEqual(S('pasoNivel(6.5,NIVEL)'), 'llegó al nivel de evacuación (6,50 m)');
  assert.strictEqual(S('pasoNivel(6.2,NIVEL)'), '20 cm arriba del nivel de alerta (6,00 m)');
  assert.strictEqual(S('pasoNivel(7.6,NIVEL)'), '1,10 m arriba del nivel de evacuación (6,50 m)');
  assert.ok(codigo.includes("' m en Barranqueras: '+pasoNivel(r.h,NIVEL)+'.'") && codigo.includes("' m en '+o.lugar+': '+pasoNivel(r.h,N)+'.'"), 'Paraná y Paraguay');
  assert.ok(!codigo.includes('superó el nivel'), 'ya no dice "superó"');
});

prueba('secciones contraíbles: las principales siempre abiertas, las contraíbles empiezan cerradas, nada se pide con la sección cerrada', () => {
  const sec = id => (new RegExp('<section aria-labelledby="' + id + '"([^>]*)>').exec(html) || [])[1];
  for (const id of ['t-mapa', 't-smn', 't-hacer', 't-sem', 't-rio']) assert.ok(!/plegable/.test(sec(id)), id + ' no se puede cerrar');
  for (const id of ['t-otros', 't-anim', 't-nino', 't-fuentes', 't-acerca']) assert.ok(/class="plegable" data-cerrada (data-ancha )?data-pista="[^"]{10,80}"$/.test(sec(id)), id + ' empieza cerrada y dice qué tiene');
  assert.ok(/\.pleg\[aria-expanded="true"\]>\.tt>small\{display:none\}/.test(html), 'la pista se oculta al abrir');
  assert.ok(codigo.includes("const conSat=k=>abierta('t-anim')&&"), 'sin satélite con la animación cerrada');
  assert.ok(/if\(abierta\('t-nino'\)\)ir\(\);else alAbrir\('t-nino'/.test(codigo), 'el mapa del Pacífico espera a que se abra');
  assert.ok(/a\[href\^="#t-"\][^\n]*abrirSec/.test(codigo), 'los enlaces abren la sección');
  assert.strictEqual(S('abierta("t-otros")'), true, 'sin iniciar, todo cuenta como abierto');
});

prueba('umbrales de lluvia', () => {
  const n = (cayo, viene, max) => S(`nivelLluvia({cayo:${cayo},viene:${viene},max:${max}})`);
  assert.strictEqual(n(0, 0, 0), 0);
  assert.strictEqual(n(80, 0, 0), 0);      // lo ya caído, solo, no alcanza
  // Desde el 12/11/2026 la lluvia sola no da amarillo (lo da la alerta del SMN): lo que antes era amarillo queda en verde
  assert.strictEqual(n(0, 70, 0), 0);
  assert.strictEqual(n(0, 10, 45), 0);
  assert.strictEqual(n(60, 60, 0), 0);
  assert.strictEqual(n(0, 120, 0), 2);
  assert.strictEqual(n(0, 10, 80), 2);
  assert.strictEqual(n(100, 70, 0), 2);
  assert.strictEqual(n(100, 69, 0), 0);
  // El rojo mira solo hoy y los 2 días siguientes (desde el 17/10/2026)
  const n3 = (cayo, viene, max, viene3, max3) => S(`nivelLluvia({cayo:${cayo},viene:${viene},max:${max},viene3:${viene3},max3:${max3}})`);
  assert.strictEqual(n3(16, 130, 115, 10, 5), 0);     // La Leonesa, 17/10: 115 mm a 6 días → no cambia el color
  assert.strictEqual(n3(2, 72.1, 30.4, 8, 7.3), 0);   // Los Frentones, 12/11: 72 mm en la semana, 8 en 3 días → verde
  assert.strictEqual(n3(0, 130, 40, 120, 40), 2);     // 120 mm en 3 días → rojo
  assert.strictEqual(n3(0, 90, 85, 85, 85), 2);       // 80 mm o más en un día dentro de los 3 → rojo
  assert.strictEqual(n3(100, 90, 30, 70, 30), 2);     // cayeron 100 y vienen 70 en 3 días → rojo
  assert.strictEqual(n3(100, 90, 30, 69, 30), 0);
  for (let c = 0; c <= 200; c += 10) for (let v = 0; v <= 200; v += 10) for (const m of [0, 45, 79, 80])
    assert.notStrictEqual(n3(c, v + 50, m, v, Math.min(m, v)), 1, 'la lluvia nunca da amarillo');
  assert.ok(S(`rojoLejos({cayo:16,viene:130,max:115,viene3:10,max3:5})`) && !S(`rojoLejos({cayo:0,viene:130,max:85,viene3:120,max3:85})`));
  assert.ok(S('ROJO_LEJOS').includes('más de 3 días') && S('ROJO_LEJOS').includes('no cambia el color') && html.includes('Solo cuentan hoy y los 2 días siguientes.'));
  // Textos: el amarillo sale del SMN, no de la lluvia
  assert.ok(!/<td><b>Amarillo<\/b><\/td>/.test(html), 'la tabla no tiene fila de amarillo');
  assert.ok(html.includes('<b>Amarillo:</b> alerta amarilla del SMN o, en la costa, el Paraná alto.'));
  assert.ok(html.includes('<b>Naranja:</b> alerta naranja del SMN o, en la costa, el Paraná y lo que prevé el INA.'));
  assert.ok(html.includes('de la altura del <b>Paraná</b> (en la costa) y de la lluvia muy fuerte.'));
  const t = S(`txtViene({cayo:2,viene:72.1,max:30.4,maxDia:'2026-11-17',viene3:8,max3:7.3,maxDia3:'2026-11-14'},'entre hoy')`);
  assert.ok(t.includes('entre hoy y los 2 días siguientes') && t.includes('en la semana') && !t.includes('un solo día'), t);
  assert.ok(S(`txtViene({cayo:0,viene:60,max:50,maxDia:'2026-11-13',viene3:60,max3:50,maxDia3:'2026-11-13'},'entre hoy')`).includes('en un solo día'));
});

prueba('suma de lluvia: lo caído es antes de hoy, lo que viene incluye hoy', () => {
  const r = S(`sumarLluvia(['2026-10-05','2026-10-06','2026-10-07','2026-10-08'],[10,20,5,40],'2026-10-07')`);
  assert.strictEqual(r.cayo, 30); assert.strictEqual(r.viene, 45);
  assert.strictEqual(r.max, 40); assert.strictEqual(r.maxDia, '2026-10-08');
  const t = S(`sumarLluvia(['2026-10-16','2026-10-17','2026-10-18','2026-10-19','2026-10-20','2026-10-21'],[3,1,2,4,50,9],'2026-10-17')`);
  assert.strictEqual(t.viene, 66); assert.strictEqual(t.viene3, 7); assert.strictEqual(t.max3, 4); assert.strictEqual(t.max, 50);   // hoy y 2 días más
});

prueba('río: colores según altura, tendencia y pronóstico del INA', () => {
  const rio = (hoy, obs, prono) => S(`hoy='${hoy}';LISTO=true;D.rio={datos:{obs:${JSON.stringify(obs)}},vivo:true,t:new Date()};
    D.prono=${prono ? `{datos:${JSON.stringify(prono)},vivo:true,t:new Date()}` : '{datos:null}'};riesgoRio()`);
  // Gráfico: las defensas de la ciudad (9,50 m) van como marca arriba mientras el río y el pronóstico están debajo de 8 m; desde 8 m, como línea
  const graf = (obs, prono) => { const e = { style: {} }; elementos.rio = e; rio('2027-03-10', obs, prono); S('pintarRio()'); delete elementos.rio; return e.innerHTML };
  let gr = graf([['2027-03-07', 5.5], ['2027-03-10', 5.6]]);
  assert.ok(gr.includes('class="defMarca"') && gr.includes('Defensas de la ciudad: unos 9,50 m') && !gr.includes('var(--titulo)" stroke-width'), 'lejos: solo la marca');
  gr = graf([['2027-03-07', 7.9], ['2027-03-10', 8.1]]);
  assert.ok(!gr.includes('class="defMarca"') && gr.includes('stroke="var(--titulo)"') && gr.includes('no protegen las islas ni la costa de afuera'), 'cerca: línea y leyenda');
  // 17/11/2026 (Mariano): el gráfico muestra solo lo medido; el pronóstico del INA va en tarjetas, con aviso o sin él.
  const pr = (f) => ({ emitido: '2027-03-08T03:00:00.000Z', p: f });
  const svg = h => h.slice(h.indexOf('<svg'), h.indexOf('</svg>'));
  gr = graf([['2027-03-08', 6.5], ['2027-03-10', 6.8]], pr([['2027-03-08', 6.5, 6.5, 6.5], ['2027-03-12', 7, 7.23, 7.8], ['2027-03-17', 5.8, 6.37, 6.6]]));
  assert.ok(!svg(gr).includes('7,23') && !svg(gr).includes('rioPrev') && !svg(gr).includes('stroke-dasharray="2 4"') && !gr.includes('Previsto por el INA y su rango'), 'el gráfico no dibuja el pronóstico');
  assert.ok(gr.includes('Lo que prevé el INA') && gr.includes('>7,23 m<') && gr.includes('entre 7,00 y 7,80') && gr.includes('>6,37 m<') && gr.includes('entre 5,80 y 6,60'), 'cada fecha en su tarjeta, con su altura y su rango');
  assert.ok(gr.includes('id="d-rio-prono"'), 'explicación del pronóstico junto a las tarjetas');
  gr = graf([['2027-03-08', 6], ['2027-03-10', 6.1]], pr([['2027-03-12', 7, 7.1, 7.3], ['2027-03-17', 7.2, 7.4, 7.6]]));
  assert.ok(gr.includes('prevé pasar el nivel de evacuación') && gr.includes('Lo que prevé el INA') && gr.includes('>7,40 m<') && gr.includes('entre 7,20 y 7,60'), 'con aviso, las tarjetas también van');
  gr = graf([['2027-03-08', 6.5], ['2027-03-10', 6.8]]);
  assert.ok(!gr.includes('Lo que prevé el INA') && !gr.includes('d-rio-prono'), 'sin pronóstico, ni tarjetas ni explicación');
  // 17/11/2026: con el río bajando y alerta oficial vigente en la costa, la sección del río lo dice (como la tarjeta del municipio)
  S(`D.oficial={datos:{mun:{'Barranqueras':3,'Resistencia':2,'Basail':2}},vivo:true,t:new Date()}`);
  gr = graf([['2027-03-07', 6.56], ['2027-03-10', 6.23]]);
  assert.ok(gr.includes('La alerta oficial sigue vigente en 3 municipios de la costa.') && gr.includes('no vuelvas a tu casa hasta que lo indiquen los organismos oficiales'), 'río que baja con alerta oficial en la costa');
  gr = graf([['2027-03-07', 6.0], ['2027-03-10', 6.23]]);
  assert.ok(!gr.includes('rioSigue'), 'si el río crece y está sobre la alerta, no hace falta');
  S(`D.oficial={datos:{mun:{'Charata':2}},vivo:true,t:new Date()}`);
  gr = graf([['2027-03-07', 6.56], ['2027-03-10', 6.23]]);
  assert.ok(!gr.includes('rioSigue'), 'sin alerta en la costa, no se muestra');
  S(`D.oficial={datos:null}`);
  // 17/11/2026: el río medido hoy (6,23 m) reemplaza a lo previsto para hoy (6,31 m, hasta 6,70 m). El texto no puede decir que sube
  // ni que "puede llegar a evacuación" mientras el gráfico baja: solo cuentan las fechas posteriores a la última lectura.
  const hoy17 = pr([['2027-03-06', 6.61, 6.61, 6.61], ['2027-03-10', 6, 6.31, 6.7], ['2027-03-17', 5.4, 5.68, 6.2]]);
  gr = graf([['2027-03-09', 6.37], ['2027-03-10', 6.23]], hoy17);
  assert.ok(!gr.includes('puede llegar') && !gr.includes('6,31') && !gr.includes('6,70') && gr.includes('5,68 m'), 'lo previsto para un día ya medido no se usa');
  assert.strictEqual(S(`casoProno(resumenProno(),6.23)`), '');
  gr = graf([['2027-03-08', 6.37], ['2027-03-09', 6.23]], hoy17);   // sin lectura de hoy, lo previsto para hoy sigue valiendo
  assert.ok(gr.includes('6,31 m'), 'sin lectura del día, el pronóstico de ese día se muestra');
  // Sin pronóstico
  assert.strictEqual(rio('2027-03-10', [['2027-03-07', 4.0], ['2027-03-10', 4.0]]).c, 'verde');
  assert.strictEqual(rio('2027-03-10', [['2027-03-07', 5.5], ['2027-03-10', 5.7]]).c, 'amarillo');   // cerca y creciendo
  assert.strictEqual(rio('2027-03-10', [['2027-03-07', 5.7], ['2027-03-10', 5.7]]).c, 'verde');      // cerca pero estable
  assert.strictEqual(rio('2027-03-10', [['2027-03-10', 6.1]]).c, 'amarillo');
  assert.strictEqual(rio('2027-03-10', [['2027-03-10', 6.5]]).c, 'rojo');
  assert.strictEqual(rio('2027-03-10', [['2027-03-06', 6.6]]).c, 'gris');                             // lectura de hace 4 días
  // Con pronóstico: cuenta el valor más alto del rango, solo en fechas que faltan y si no es viejo
  const p = (emitido, filas) => ({ emitido: emitido + 'T03:00:00.000Z', p: filas });
  const bajo = [['2026-10-08', 4.4]];
  const real = p('2026-10-06', [['2026-10-06', 4.27, 4.27, 4.27], ['2026-10-13', 4.9, 5.34, 5.7], ['2026-10-20', 5.2, 5.55, 6]]);
  assert.strictEqual(rio('2026-10-08', bajo, real).c, 'amarillo');                                     // el máximo toca 6,00 m
  assert.ok(rio('2026-10-08', bajo, real).por.includes('20/10'));
  assert.strictEqual(rio('2026-10-08', bajo, p('2026-10-06', [['2026-10-13', 4.9, 5.34, 5.7], ['2026-10-20', 5.2, 5.55, 5.99]])).c, 'verde');
  assert.strictEqual(rio('2026-10-12', [['2026-10-12', 4.4]], p('2026-10-09', [['2026-10-10', 5, 6.2, 6.4], ['2026-10-20', 5, 5.5, 5.9]])).c, 'verde');   // la fecha alta ya pasó
  assert.strictEqual(rio('2026-10-15', [['2026-10-15', 4.4]], p('2026-10-06', [['2026-10-20', 5.2, 6.2, 6.4]])).c, 'verde');   // pronóstico de hace 9 días: no se usa
  assert.strictEqual(rio('2026-10-08', [['2026-10-03', 4.0]], real).c, 'amarillo');                    // lectura vieja, pero el pronóstico avisa
  assert.strictEqual(rio('2026-10-08', [['2026-10-08', 6.6]], real).c, 'rojo');                        // el rojo sale solo de la lectura
  // Naranja: el valor más probable del INA llega a 6,50 m y el río todavía no (desde el 13/10/2026)
  assert.strictEqual(rio('2026-10-08', bajo, p('2026-10-06', [['2026-10-13', 6.4, 6.7, 7]])).c, 'naranja');
  assert.strictEqual(rio('2026-10-08', bajo, p('2026-10-06', [['2026-10-13', 6.0, 6.49, 7]])).c, 'amarillo');   // solo el más alto del rango pasa 6,50
  assert.strictEqual(rio('2026-10-08', bajo, p('2026-10-06', [['2026-10-13', 6.0, 6.5, 6.8]])).c, 'naranja');    // justo 6,50
  assert.strictEqual(rio('2026-10-08', [['2026-10-03', 4.0]], p('2026-10-06', [['2026-10-13', 6.4, 6.7, 7]])).c, 'naranja');   // lectura vieja, pronóstico al día
  assert.strictEqual(rio('2026-10-08', [['2026-10-08', 6.6]], p('2026-10-06', [['2026-10-13', 6.4, 6.7, 7]])).c, 'rojo');      // el río ya pasó 6,50
  assert.strictEqual(rio('2026-10-15', [['2026-10-15', 4.4]], p('2026-10-06', [['2026-10-20', 6.4, 6.7, 7]])).c, 'verde');     // pronóstico de hace 9 días: no se usa
  // Caso real del 13/10/2026: 5,27 m creciendo; INA 7,30 m para el 20/10 (entre 6,75 y 7,55)
  const dia13 = rio('2026-10-13', [['2026-10-06', 4.27], ['2026-10-10', 4.88], ['2026-10-13', 5.27]],
    p('2026-10-13', [['2026-10-13', 5.2, 5.3, 5.4], ['2026-10-20', 6.75, 7.3, 7.55], ['2026-10-27', 5.9, 6.39, 6.9]]));
  assert.strictEqual(dia13.c, 'naranja'); assert.strictEqual(dia13.et, 'Naranja');
  assert.ok(dia13.por.includes('7,30 m para el 20/10 (entre 6,75 y 7,55)') && dia13.por.includes('pasaría el nivel de evacuación (6,50 m)'), dia13.por);
  assert.ok(!/alerta naranja/i.test(dia13.por), 'no se presenta como alerta oficial');
  // Amarillo por pronóstico: nombra el nivel que alcanza el valor más alto del rango
  assert.ok(rio('2026-10-08', bajo, p('2026-10-06', [['2026-10-13', 6.0, 6.3, 6.6]])).por.includes('puede alcanzar el nivel de evacuación (6,50 m)'));
  assert.ok(rio('2026-10-08', bajo, real).por.includes('puede alcanzar el nivel de alerta (6,00 m)'));
  // Con el río arriba de la alerta y el pronóstico sin llegar a la evacuación, no repite "puede alcanzar el nivel de alerta"
  const arriba = rio('2026-10-08', [['2026-10-08', 6.2]], p('2026-10-06', [['2026-10-13', 6.0, 6.2, 6.4]]));
  assert.strictEqual(arriba.c, 'amarillo'); assert.ok(!arriba.por.includes('puede alcanzar'), arriba.por);
  // El semáforo pone el naranja entre el rojo y el amarillo, con su color
  assert.ok(codigo.includes("ORD={rojo:0,naranja:1,amarillo:2,gris:3,verde:4}"), 'orden del semáforo');
  assert.ok(/\.sem li\.naranja\{background:var\(--naranja-bg\)\}/.test(html) && /\.naranja \.luz\{background:var\(--naranja\)/.test(html), 'color del renglón naranja');
  assert.strictEqual((html.match(/--naranja:#[0-9a-f]{6}/g) || []).length, 1, 'naranja definido una vez (siempre claro)');
  assert.ok(!/prefers-color-scheme:\s*dark\)\s*\{/.test(html), 'sin modo oscuro: el sitio es siempre claro, como el portal');
  // Pide a los navegadores que no lo oscurezcan solos (modo oscuro automático de Chrome)
  assert.ok(html.includes('<meta name="color-scheme" content="only light">') && html.includes(':root{color-scheme:only light}'), 'solo claro: sin oscurecido automático');
  // En el mapa, el amarillo es más claro que en el resto del sitio, para que no se confunda con el naranja
  assert.ok(/--amarillo-mapa:#f5c400; --verde-mapa:#2ea043; --naranja-mapa:#f07c00; --rojo-mapa:#e5302f;/.test(html) && codigo.includes("p.setAttribute('fill','var(--'+(k.c?cMapa(k.c):'land')+')');") && codigo.includes("p.setAttribute('fill','var(--'+cMapa(c)+')')});") && ['verde','amarillo','naranja','rojo'].every(c=>new RegExp('data-c="'+c+'"[^>]*><i style="background:var\\(--'+c+'-mapa\\)').test(html)), 'colores del mapa, sus puntos y la leyenda con los tonos de las alertas oficiales (12/11/2026)');
  assert.deepStrictEqual(JSON.parse(S("JSON.stringify(['verde','amarillo','naranja','rojo','gris'].map(cMapa))")), ['verde-mapa','amarillo-mapa','naranja-mapa','rojo-mapa','gris']);
  // El Paraguay no tiene naranja (no hay pronóstico en Puerto Bermejo)
  const py = codigo.slice(codigo.indexOf('function riesgoParaguay'), codigo.indexOf('/* ---------- pantalla'));
  assert.ok(py.length > 100 && !py.includes("'naranja'"));
  S(`D.prono={datos:null}`);
});

prueba('mapa: la costa del Paraná toma el color más alto entre la lluvia y el río; los demás municipios con zonas bajas lo siguen hasta su techo', () => {
  const idx = n => S(`GEO.mun.findIndex(m=>m[0]==='${n}')`);
  const B = idx('Barranqueras'), V = idx('Puerto Vilelas'), C = idx('Isla del Cerrito'), F = idx('Fontana'), R = idx('Resistencia');
  assert.deepStrictEqual(JSON.parse(JSON.stringify(S('RIBERA'))), ['Barranqueras', 'Puerto Vilelas']);
  assert.ok([B, V, C, F, R].every(i => i >= 0));
  const col = (lluvia, obs, prono, dia = '2026-10-13') => JSON.parse(S(`hoy='${dia}';LISTO=true;SMN=SMN_VACIO;
    D.rio={datos:{obs:${JSON.stringify(obs)}},vivo:true,t:new Date()};D.prono=${prono ? `{datos:${JSON.stringify(prono)},vivo:true,t:new Date()}` : '{datos:null}'};
    M.R=${lluvia ? `LOCS.map(()=>({c:'${lluvia}',et:ETQ['${lluvia}'],por:'x'}))` : '[]'};
    M.est=${lluvia ? `Object.fromEntries(GEO.mun.map((m,i)=>[i,{c:'${lluvia}',ll:{cayo:0,viene:0,max:0}}]))` : '{}'};M.tEst=Date.now();M.todos=${lluvia ? "'listo'" : "''"};
    JSON.stringify([${B},${V},${C},${F},${R}].map(i=>{const k=colorDe(i);return [k.c,k.tipo,!!k.rio]}))`));
  const obs13 = [['2026-10-06', 4.27], ['2026-10-10', 4.88], ['2026-10-13', 5.27]];
  const pr13 = { emitido: '2026-10-13T03:00:00.000Z', p: [['2026-10-13', 5.2, 5.3, 5.4], ['2026-10-20', 6.75, 7.3, 7.55]] };
  // Caso real del 13/10: el renglón del Paraná en naranja pinta la costa; Fontana y Resistencia siguen con su lluvia
  assert.deepStrictEqual(col('verde', obs13, pr13), [['naranja', 'gran', true], ['naranja', 'gran', true], ['naranja', 'est', true], ['verde', 'gran', false], ['naranja', 'seg', true]]);
  // La lluvia en rojo gana al naranja del río
  assert.deepStrictEqual(col('rojo', obs13, pr13).map(x => x[0] + x[2]), ['rojofalse', 'rojofalse', 'rojofalse', 'rojofalse', 'rojofalse']);
  // Río en verde: no cambia nada
  assert.deepStrictEqual(col('amarillo', [['2026-10-13', 4.0]]).slice(0, 3).map(x => x[0] + x[2]), ['amarillofalse', 'amarillofalse', 'amarillofalse']);
  // Río sobre la evacuación: rojo aunque la lluvia esté en amarillo
  assert.deepStrictEqual(col('amarillo', [['2026-10-13', 6.6]]).map(x => x[0]), ['rojo', 'rojo', 'rojo', 'amarillo', 'naranja']);   // Isla del Cerrito hasta rojo (18/10); Resistencia, hasta naranja
  // Caso real del 17/10: río sobre la alerta (6,08 m) y el INA prevé pasar la evacuación (7,23 m): renglón en rojo, como el comunicado oficial
  const obs17 = [['2026-10-11', 5.01], ['2026-10-14', 5.4], ['2026-10-16', 6.08]];
  const pr17 = { emitido: '2026-10-16T03:00:00.000Z', p: [['2026-10-16', 6.08, 6.08, 6.08], ['2026-10-20', 7, 7.23, 7.8]] };
  assert.deepStrictEqual(col('verde', obs17, pr17, '2026-10-17').map(x => x[0]), ['rojo', 'rojo', 'rojo', 'verde', 'naranja']);   // Isla del Cerrito hasta rojo; Resistencia con su techo
  const rr = JSON.parse(S(`JSON.stringify(riesgoRio())`));
  assert.ok(rr.pr && rr.por.includes('queda en rojo'), rr.por);
  assert.ok(JSON.parse(S(`JSON.stringify(rioInfo(colorDe(${B})))`)).includes('El rojo sale de la altura de hoy y de lo que prevé el INA'));
  // El detalle de Resistencia (localidad del semáforo) dice el color del mapa (naranja por el río) y aparte el de la lluvia
  const inf = {}; elementos.mInfo = inf; S(`M.sel=${R};pintarInfo();M.sel=-1`); delete elementos.mInfo;
  assert.ok(inf.innerHTML.includes('<b>Naranja</b>') && !inf.innerHTML.includes('<b>Verde</b>'), 'el color grande es el del mapa: ' + inf.innerHTML.slice(0, 300));
  assert.ok(inf.innerHTML.includes('No hay datos de lluvia al día') && !inf.innerHTML.includes('semáforo está en') && inf.innerHTML.includes('Naranja por el río Paraná'), inf.innerHTML.slice(0, 400));
  col('verde', [['2026-10-17', 4.0]], null, '2026-10-17'); const inf2 = {}; elementos.mInfo = inf2; S(`M.sel=${R};pintarInfo();M.sel=-1`); delete elementos.mInfo;
  assert.ok(inf2.innerHTML.includes('Lluvia y alertas del SMN') && inf2.innerHTML.includes('<b>Verde</b>'), 'sin el río, como siempre: ' + inf2.innerHTML.slice(0, 200));
  // Río sobre la alerta, pero el pronóstico no pasa la evacuación: sigue amarillo
  assert.strictEqual(col('verde', obs17, { emitido: '2026-10-16T03:00:00.000Z', p: [['2026-10-20', 6.0, 6.3, 6.45]] }, '2026-10-17')[0][0], 'amarillo');
  // Sin datos de lluvia todavía, el río igual pinta la costa
  assert.deepStrictEqual(col(null, obs13, pr13).slice(0, 3).map(x => x[0] + x[1]), ['naranjario', 'naranjario', 'naranjario']);
  // Leyenda con el naranja: alerta naranja del SMN (desde el 12/11/2026) o el Paraná en la costa
  assert.ok(/data-c="naranja"[^<]*<i style="background:var\(--naranja-mapa\)[^>]*><\/i>Naranja<\/button>/.test(html) && html.includes('<li data-c="naranja"><b>Naranja:</b> alerta naranja del SMN o, en la costa, el Paraná y lo que prevé el INA.</li>'), 'leyenda');
  // Desde el 13/11/2026: con el Monitoreo o el SMN no hay lista de colores (el color es el oficial tal cual); solo la del cálculo de antes
  assert.ok(!html.includes('del municipio en el Monitoreo del Niño.</li>') && !html.includes('<b>Amarillo:</b> alerta amarilla del SMN.</li>'), 'sin la leyenda repetida de cada modo');
  assert.ok(!html.includes('cuando el pronóstico del INA prevé pasar el nivel de evacuación. No es'), 'el naranja ya no dice solo lo del pronóstico');
  assert.ok(!html.includes('Es la única forma de que el mapa muestre rojo por el río') && !html.includes('nunca a rojo'), 'sin los textos de antes del 17/10');
  assert.strictEqual(S('ETQ.naranja'), 'Naranja');
  assert.ok(/#mInfo\.naranja\{border-color:var\(--naranja\)\}/.test(html), 'borde del detalle');
  // Colonia Benítez: con el Paraná fuera del verde sigue al río, también en rojo (San Pedro Pescador y Puerto Antequeras, fuera del cordón de defensa)
  const CB = idx('Colonia Benítez'); assert.ok(CB >= 0);
  const RP = JSON.parse(JSON.stringify(S('RIBERA_PISO')));
  assert.deepStrictEqual(Object.keys(RP).map(n => n + ':' + RP[n].t), ['Resistencia:naranja', 'Margarita Belén:naranja', 'Colonia Benítez:rojo', 'Isla del Cerrito:rojo', 'La Leonesa:amarillo', 'Las Palmas:amarillo', 'Puerto Bermejo:amarillo', 'General Vedia:amarillo', 'Basail:amarillo']);
  assert.ok(Object.keys(S('RIBERA_PISO')).every(n => idx(n) >= 0), 'todos están en el mapa');
  const cb = (lluvia, obs, prono) => { col(lluvia, obs, prono); return JSON.parse(S(`(k=>JSON.stringify([k.c,!!k.rio,!!k.piso,rioInfo(k)]))(colorDe(${CB}))`)); };
  let r = cb('verde', obs13, pr13);   // río en naranja (caso real del 13/10): Colonia Benítez llega a naranja
  assert.deepStrictEqual(r.slice(0, 3), ['naranja', true, true]);
  assert.ok(r[3].includes('Naranja por el río Paraná') && r[3].includes('San Pedro Pescador') && r[3].includes('Puerto Antequeras') && r[3].includes('#t-rio') && !r[3].includes('defensas'), r[3]);
  // Los demás municipios con zonas bajas: amarillo con su propia aclaración
  for (const [n, z] of [['La Leonesa', 'río Paraguay'], ['Puerto Bermejo', 'Puerto Bermejo Viejo'], ['Basail', 'zona rural'], ['General Vedia', 'Bermejo'], ['Las Palmas', 'río Paraguay']]) {
    const q = JSON.parse(S(`(k=>JSON.stringify([k.c,!!k.rio,rioInfo(k)]))(colorDe(${idx(n)}))`));
    assert.deepStrictEqual(q.slice(0, 2), ['amarillo', true], n);   // río en naranja: techo amarillo
    assert.ok(q[2].includes(z) && q[2].includes('alertas oficiales') && !q[2].includes('San Pedro'), n + ': ' + q[2]);
  }
  assert.strictEqual(JSON.parse(S(`JSON.stringify(colorDe(${idx('Basail')}).c)`)), 'amarillo');
  r = cb('verde', [['2026-10-13', 6.6]]);   // río en rojo: Colonia Benítez también en rojo, por su costa
  assert.deepStrictEqual(r.slice(0, 2), ['rojo', true]);
  assert.ok(r[3].includes('Rojo por el río Paraná') && r[3].includes('fuera del cordón de defensa') && !r[3].includes('el agua del río queda afuera'), r[3]);
  assert.deepStrictEqual(cb('rojo', obs13, pr13).slice(0, 2), ['rojo', false]);                // la lluvia en rojo gana
  assert.deepStrictEqual(cb('amarillo', obs13, pr13).slice(0, 2), ['naranja', true]);          // amarillo por lluvia: el río la sube a naranja
  assert.deepStrictEqual(cb('verde', [['2026-10-13', 4.0]]).slice(0, 2), ['verde', false]);     // río en verde: nada
  assert.deepStrictEqual(cb(null, obs13, pr13).slice(0, 2), ['naranja', true]);                // sin lluvia todavía
  // Fontana no sigue al río; Isla del Cerrito llega a rojo; Resistencia y Margarita Belén, hasta naranja (también con el río en rojo); Resistencia dice lo de las defensas
  assert.deepStrictEqual(col('verde', [['2026-10-13', 6.6]]).slice(2).map(x => x[0]), ['rojo', 'verde', 'naranja']);
  assert.deepStrictEqual(col('verde', obs13, pr13).slice(3).map(x => x[0]), ['verde', 'naranja']);
  assert.strictEqual(JSON.parse(S(`JSON.stringify(colorDe(GEO.mun.findIndex(m=>m[0]==='Margarita Belén')).c)`)), 'naranja');
  const rs = JSON.parse(S(`JSON.stringify(rioInfo(colorDe(${R})))`));
  assert.ok(rs.includes('fuera de las defensas') && rs.includes('el agua del río queda afuera') && !rs.includes('no hace falta hacer nada'), rs);
  S(`D.prono={datos:null};M.R=[];M.est={};M.todos=''`);
});

prueba('celulares lentos: formatos armados una sola vez, la página no salta al cargar y el ícono liviano', () => {
  // Armar un formato de fecha o de número en cada uso trababa la página casi un segundo en un celular lento
  assert.ok(!/new Intl\.\w+\([^)]*\)\.format\(/.test(codigo) && !codigo.includes('toLocaleString('), 'ningún formato se arma en cada uso');
  assert.strictEqual(S("nf(1234.5,1)"), '1.234,5'); assert.strictEqual(S("nf(6.8,2)"), '6,80'); assert.strictEqual(S("nf(38000)"), '38.000');
  assert.strictEqual(S("fFechaHora(new Date('2026-10-18T22:51:00Z'))"), '18/10, 19:51 h');
  assert.strictEqual(S("diaAR(new Date('2026-10-19T02:30:00Z'))"), '2026-10-18'); assert.strictEqual(S("fDiaLargo('2026-10-21')"), 'miércoles 21/10');
  // El lugar del botón Compartir queda reservado hasta que corre el código (el botón sigue empezando oculto), y el del mapa también
  assert.ok(html.includes('@media screen{html:not(.emb) #instalar[hidden]{display:flex!important;visibility:hidden}html:not(.emb) #instalar[hidden] #btnCompartir,html:not(.emb) #instalar[hidden] #btnLetra{display:inline-flex!important}}'), 'lugar reservado para Compartir (y A+, desde el 4/11)');
  const base = S('BASE'), ar = /#mapa\{[^}]*aspect-ratio:(\d+)\/(\d+)\}/.exec(html);
  assert.ok(ar && Number(ar[1]) === base.w && Number(ar[2]) === base.h, 'el lugar del mapa tiene la misma forma que BASE (si cambia BASE, cambiar aspect-ratio)');
  // El botón "Instalar app" usa el ícono liviano (el mismo dibujo que los íconos de la app), que ya está en caché como ícono de la pestaña
  assert.ok(html.includes('<img src="icono.svg" alt="" width="28" height="28">Instalar app') && html.includes('<link rel="icon" href="icono.svg"'), 'ícono liviano en el botón');
  assert.ok(fs.statSync(path.join(raiz, 'icono.svg')).size < 3000, 'icono.svg es liviano');
});

prueba('publicar: Netlify corre las pruebas antes de publicar, con Node 22', () => {
  const toml = fs.readFileSync(path.join(raiz, 'netlify.toml'), 'utf8');
  assert.ok(/\[build\]\s+publish = "\."\s+command = "node pruebas\/reglas\.test\.js"/.test(toml), 'si una prueba falla, Netlify no publica');
  assert.ok(/\[build\.environment\]\s+NODE_VERSION = "22"/.test(toml), 'Node 22 en Netlify');
});

prueba('accesibilidad y textos: parte principal de la página y la llave de la luz solo sin pisar agua', () => {
  assert.strictEqual((html.match(/<main>/g) || []).length, 1); assert.strictEqual((html.match(/<\/main>/g) || []).length, 1);
  assert.ok(html.indexOf('<main>') < html.indexOf('class="aviso info"') && html.indexOf('</main>') < html.indexOf('<footer>') && html.indexOf('</header>') < html.indexOf('<main>'), 'el encabezado y el pie quedan afuera');
  assert.ok(/main\{display:flex;flex-direction:column;gap:16px/.test(html), 'mismo espacio entre secciones que antes');
  assert.strictEqual((html.match(/si podés llegar sin pisar agua, bajá la llave de la luz/g) || []).length, 2, 'lluvia fuerte y crecida del río');
  assert.ok(!html.includes('<b>Si entra agua a tu casa:</b> bajá la llave'), 'sin la versión anterior');
});

prueba('navegación: índice arriba del mapa, botón para volver al índice, Atrás vuelve adonde estaba y botones grandes en las franjas', () => {
  // Índice: debajo de las franjas, antes del mapa; cada botón lleva a una sección que existe
  const i0 = html.indexOf('id="indice"');
  assert.ok(i0 > html.indexOf('id="rioBanda"') && i0 < html.indexOf('id="t-mapa"'), 'debajo de las franjas y arriba del mapa');
  const nav = html.slice(i0, html.indexOf('</nav>', i0)), destinos = [...nav.matchAll(/href="#(t-[a-z]+)"/g)].map(m => m[1]);
  assert.deepStrictEqual(destinos, ['t-mapa', 't-smn', 't-hacer', 't-tel', 't-sem', 't-rio', 't-otros', 't-anim', 't-nino', 't-fuentes']);
  for (const d of destinos) assert.ok(html.includes('id="' + d + '"'), 'falta la sección ' + d);
  // Índice lateral (computadora, desde 1100 px): mismos destinos que el de arriba, que en esa pantalla se esconde junto con "↑ Índice";
  // en el celular, en el portal y al imprimir no se ve; el mapa va al lado de su detalle
  const l0 = html.indexOf('id="lado"'), lado = html.slice(l0, html.indexOf('</nav>', l0));
  assert.ok(l0 > html.indexOf('<header') && l0 < html.indexOf('</header>'), 'el índice lateral va en la columna del nombre del sitio');
  assert.deepStrictEqual([...lado.matchAll(/href="#(t-[a-z]+)"/g)].map(m => m[1]), destinos, 'mismos destinos que el índice de arriba');
  assert.ok(/\.lado\{display:none\}/.test(html) && html.includes('@media screen and (min-width:1100px){'), 'solo en pantallas anchas y en pantalla (no al imprimir)');
  const ancho = html.slice(html.indexOf('@media screen and (min-width:1100px){'));
  assert.ok(ancho.includes('html:is(:not(.emb),.embPc) .lado{display:flex') && ancho.includes('html:is(:not(.emb),.embPc) .indice,html:is(:not(.emb),.embPc) .aIndice{display:none!important}'), 'en el portal solo si el portal avisa su pantalla (embPc); arriba se esconde el otro índice');
  assert.ok(ancho.includes('section[aria-labelledby="t-mapa"]>#mapa{grid-column:1'), 'mapa al lado de su detalle');
  assert.ok(/function indiceLateral\(\)\{\s*const nav=\$\('lado'\);if\(!nav\|\|typeof innerHeight/.test(codigo) && codigo.includes("setAttribute('aria-current','location')"), 'marca la sección actual (también en el portal, con lo que se ve de su pantalla)');
  assert.ok(/a\[href\^="#t-"\][^\n]*abrirSec/.test(codigo), 'los enlaces del índice abren la sección cerrada');
  // Computadora (19/10): columna fija con nombre, Compartir e índice; franjas de a dos; río al lado de sus datos; tarjetas en 2 filas; secciones cerradas de a dos
  assert.ok(ancho.includes('html:is(:not(.emb),.embPc) .cab{grid-column:1;grid-row:1/span 2;position:sticky'), 'nombre del sitio e índice en la columna fija');
  assert.ok(!ancho.includes('>:is(#smnBanda,#rioBanda){grid-column:auto') && ancho.includes('main>section.plegable.cerrada:not(.solo){grid-column:auto}'), 'secciones cerradas de a dos (sin el cartel del SMN, la franja del río va sola)');
  assert.ok(!html.includes('smnBanda'), 'el cartel del SMN de arriba ya no existe (13/11/2026)');
  assert.ok(ancho.includes('#rio .rioCuerpo{display:grid') && html.includes('.rioCuerpo,.rioGraf,.rioLado{display:contents}'), 'el río al lado de sus datos; en el celular igual que antes');
  assert.ok(ancho.includes('.hSit{grid-template-columns:repeat(5,minmax(0,1fr))}'), 'tarjetas de "¿Qué está pasando?" en dos filas');
  assert.ok(/function iniciarMarcasLado\(\)\{\s*if\(typeof MutationObserver/.test(codigo) && codigo.includes("i.className='ladoPt'"), 'puntos de color en el índice lateral');
  // Dentro del portal en la computadora (20/10): con el aviso del portal (viewport) el sitio se acomoda como el original y el menú acompaña lo que se baja; sin aviso, una columna como antes
  assert.ok(codigo.includes("d.channel===CANAL&&d.type==='viewport'||d.tipo==='rios-y-clima:vista'") && codigo.includes("if(e.origin!==PORTAL||e.source!==window.parent||!d)return;") && codigo.includes("classList.toggle('embPc',f)"), 'solo hace caso al portal; recién con su aviso usa el acomodo de computadora');
  assert.ok(codigo.includes("VISTA.fijo&&PC_EMB()") && codigo.includes("FIJO&&VISTA?altoFijo():") && ancho.includes('html.embPc{scrollbar-width:none}'), 'en el portal en la computadora: marco del alto de la pantalla y el sitio se desplaza por dentro (menú fijo sin saltos)');
  assert.ok(codigo.includes("if(dy>0&&d>1){e.preventDefault();pasarAlPortal(Math.min(dy,d))}") && codigo.includes("{channel:CANAL,type:'scroll-by',dy,smooth:!!suave},PORTAL"), 'mientras el marco no llegó arriba, la rueda mueve la página del portal; solo al portal');
  assert.ok(codigo.includes("if(AVISAR_ALTO)AVISAR_ALTO();\n}") && codigo.includes("else if(dy<0&&si<=0||dy>0&&si>=mx-1){e.preventDefault();pasarAlPortal(dy)}") && codigo.includes("if(si>1&&si<mx-1&&Math.abs(d)>1)pasarAlPortal(d)},250)") && ancho.includes('html.embPc .cab{min-height:0;scrollbar-width:none}'), 'sin avisos en ronda; arriba de todo o al final la rueda pasa al portal; quieto, se acomoda; menú sin alto mínimo en el portal');
  // Menú lateral (19/10, mediodía): ocupa el alto de la pantalla, íconos, renglón con el estado (el río nunca dice "alerta"), barrita de avance y "↑ Arriba" (el 911 se sacó del pie el 20/10)
  assert.ok(ancho.includes('height:calc(100vh - 32px)') && html.includes('<span class="ladoProg" aria-hidden="true"><i id="ladoProg"></i></span>') && html.includes('.ladoPie{display:none}'), 'alto completo, avance y pie solo en computadora');
  assert.ok(html.includes('<div id="t-tel">') && html.includes('· <a href="#t-tel">Más teléfonos</a> ·') && html.includes('<div class="ladoFila"><button class="btn" type="button" id="ladoArriba">↑ Arriba</button></div>') && !html.includes('ladoTel'), 'Teléfonos lleva directo a los números');
  assert.ok(codigo.includes("x.tagName!=='H2'?x:"), 'en el índice lateral, Teléfonos se marca desde donde empiezan los números y no tapa a Qué hacer');
  assert.ok((lado.match(/class="ladoIco" aria-hidden="true"/g) || []).length === 10 && (lado.match(/class="ladoSub"/g) || []).length === 10, 'un ícono y un renglón por destino');
  assert.ok(/alt\[m\[1\]\]='En '\+m\[2\]/.test(codigo) && codigo.includes("'Alerta '+fem[nS]"), 'el renglón del río dice el color y la altura; el del SMN, la alerta');
  // "↑ Índice": empieza oculto, aparece al bajar; nunca en el portal ni al imprimir
  assert.ok(/<a class="aIndice" id="aIndice" href="#indice" hidden>/.test(html));
  assert.ok(html.includes('.emb .aIndice,.emb .indice{display:none}') && html.includes('@media print{.indice,.aIndice,.bAcc{display:none!important}}'));
  assert.ok(codigo.includes('seguro(botonIndice)'));
  // Saltos con botón: dejan marca en el historial (Atrás vuelve), salvo en el portal
  assert.ok(/function marcarSalto\(\)\{if\(EMB\)return;try\{history\.pushState/.test(codigo));
  for (const t of ["{marcarSalto();verSec($('t-mapa'))}", 'function irSec(id){abrirSec(id,true,false);marcarSalto();verSec($(id))}',
    "if(i>=0){elegir(i,true);marcarSalto();verSec($('t-mapa'))}", 'd.open=true;marcarSalto();verSec(d)'])
    assert.ok(codigo.includes(t), 'falta la marca en: ' + t);
  // Buscador: al encontrar el municipio cierra el teclado y baja hasta el mapa
  assert.ok(codigo.includes("elegir(i,true);$('mBuscar').blur()") && /if\(t<-4\|\|t>8\)\{marcarSalto\(\);verSec\(\$\('t-mapa'\)\)\}/.test(codigo));
  // Franjas: las acciones son botones de 44 px, no enlaces chicos dentro del texto
  assert.ok(html.includes('.bBtn{display:inline-flex;align-items:center;min-height:44px'));
  assert.ok(codigo.includes('<button type="button" class="btn bBtn" data-h="rio">Qué hacer</button><a class="btn bBtn" href="'));
});

prueba('secciones de arriba compactas: lo principal a la vista y el detalle desplegable', () => {
  // Cartel informativo en una línea, siempre a la vista (no es un desplegable)
  const av = /<div class="aviso info" role="note" data-corto>([\s\S]*?)<\/div>/.exec(html);
  assert.ok(av, 'cartel corto');
  assert.ok(av[1].includes('<b>Sitio informativo:</b> muestra las alertas oficiales del Centro de Monitoreo y del SMN.') && av[1].includes('href="tel:911"') && av[1].includes('href="#t-tel"') && av[1].includes('href="https://www.smn.gob.ar/alertas"'));
  assert.ok(!/<details[^>]*>[^]*?Sitio informativo/.test(html.slice(0, html.indexOf('id="rioBanda"'))), 'el cartel no se esconde');
  // Logo del Comité de Emergencia en el encabezado, fuera del portal (20/11/2026)
  const cab = html.slice(html.indexOf('<header class="cab">'), html.indexOf('</header>'));
  assert.ok(cab.includes('<img src="iconos/comite-emergencia.png" alt="Comité de Emergencia"') && !html.includes('html.emb .cab .comite{display:none}') && fs.existsSync(path.join(__dirname, '..', 'iconos', 'comite-emergencia.png')), 'logo del Comité en el encabezado');
  assert.ok(html.includes("const dirSitio=()=>PORTAL+'/rios-y-clima/';") && html.includes("const PORTAL='https://gobiernoabierto.chaco.gob.ar';"), 'Compartir pasa la dirección del portal de Gobierno Abierto');
  assert.ok(html.includes("if(EMB&&matchMedia('(hover:hover) and (pointer:fine)').matches)return;") && html.includes('.emb .instalar>:not(#btnCompartir,#compOpc){display:none!important}') && html.includes('@media screen and (hover:hover) and (pointer:fine){.emb .instalar{display:none!important}}'), 'Compartir dentro del portal: solo en celulares y tablets');
  // Mapa: leyenda corta con los mismos botones; las explicaciones en "¿Qué significa cada color?"
  const mapa = html.slice(html.indexOf('id="t-mapa"'), html.indexOf('id="t-smn"'));
  for (const c of ['verde', 'amarillo', 'naranja', 'rojo', 'gris']) assert.ok(mapa.includes('<button class="ley" type="button" data-c="' + c + '"'), 'botón ' + c);
  // Desde el 13/11/2026: "¿Qué significa cada color?" solo con el cálculo de antes (con el Monitoreo o el SMN el color es el oficial tal cual)
  assert.ok(/<details class="det vCalc" id="d-colores">\s*<summary>¿Qué significa cada color\?<\/summary>/.test(mapa) && !mapa.includes('Es el nivel que informa el Monitoreo del Niño') && mapa.includes('Sin el Monitoreo del Niño, el color lo calcula este sitio'));
  assert.ok(mapa.indexOf('id="mapa"') < mapa.indexOf('d-colores') && mapa.indexOf('id="mInfo"') < mapa.indexOf('d-colores') && mapa.indexOf('d-colores') < mapa.indexOf('id="mEstado"'), 'el mapa, el detalle y la fecha quedan a la vista');
  // Qué hacer: "Ahora en el Chaco", teléfonos y tarjetas a la vista; colores del SMN y fuentes en "Más información"
  const hacer = html.slice(html.indexOf('id="t-hacer"'), html.indexOf('id="t-sem"')), mas = hacer.indexOf('id="d-hacer-mas"');
  assert.ok(mas > hacer.indexOf('id="hHoy"') && mas > hacer.indexOf('href="tel:+543624448000"') && mas > hacer.indexOf('id="h-mochila"'));
  assert.ok(hacer.indexOf('class="hNiv"') > mas && hacer.indexOf('SINAGIR') > mas && hacer.lastIndexOf('</details>') > hacer.indexOf('SINAGIR'));
  // Desplegables: se recuerdan, se abren al imprimir y "Ver días y horarios" abre los del SMN
  assert.ok(codigo.includes('seguro(iniciarPlegables);seguro(iniciarDesplegables);') && codigo.includes("addEventListener('beforeprint',()=>{DET_IMPR=true;"));
  assert.ok(codigo.includes("if(id==='t-smn'&&a.classList.contains('bBtn'))document.querySelectorAll('#smn details.det').forEach(d=>{d.open=true});"));
  // SMN: una línea por fenómeno con su color más alto; día, horario y municipios al desplegar
  S("hoy='2026-10-19'");
  S(`SMN={emitido:new Date().toISOString(),capturado:new Date().toISOString(),leidas:5,fechas:['2026-10-19','2026-10-20','2026-10-21'],areas:GEO.mun.map((m,i)=>i),alertas:{}}`);
  S("SMN.alertas[0]=[['2026-10-21',41,0,0,3,0,1]];SMN.alertas[1]=[['2026-10-21',41,0,0,3,0,1],['2026-10-20',41,0,0,4,0,0]]");
  const el = { style: {} }; Object.assign(elementos, { smn: el }); S('pintarSMN()'); delete elementos.smn;
  assert.deepStrictEqual(JSON.parse(S('JSON.stringify(SMN_LADO)')), { niv: 4, dias: 'mañana y el miércoles 21/10' }, 'resumen para el menú lateral');
  const T = S('GEO.mun.length'), h = el.innerHTML;
  assert.strictEqual((h.match(/class="smnGrupo"/g) || []).length, 1, 'un bloque por fenómeno');
  assert.ok(h.includes('<p class="smnLinea">Para mañana y el miércoles 21/10 · 2 de ' + T + ' municipios.</p>'), h.slice(0, 600));
  assert.ok(/class="smnChip n4"/.test(h) && h.includes('alerta naranja</small>'), 'el color más alto a la vista');
  assert.ok(/<details class="det" data-ev="41"><summary>Ver horarios y municipios<\/summary>/.test(h) && h.indexOf('municipios: ') > h.indexOf('Ver horarios'), 'los municipios al desplegar');
  S("SMN_ABIERTOS.add('41');pintarSMN()"); S('SMN_ABIERTOS.clear();SMN=SMN_VACIO');
});

prueba('franja del río arriba de todo: desde amarillo, con el color y el texto del renglón', () => {
  const fr = {};
  Object.assign(elementos, { rioBanda: fr });
  const poner = (dia, obs, prono, py) => S(`hoy='${dia}';LISTO=true;D.rio={datos:{obs:${JSON.stringify(obs)}},vivo:true,t:new Date()};
    D.prono=${prono ? `{datos:${JSON.stringify(prono)},vivo:true,t:new Date()}` : '{datos:null}'};
    D.paraguay={datos:{obs:${JSON.stringify(py || [[dia, 3.0]])}},vivo:true,t:new Date()};pintarRioBanda()`);
  // Caso real del 18/10: 6,80 m en Barranqueras, sobre la evacuación; el INA prevé 7,23 m para el 20/10
  const pr16 = { emitido: '2026-10-16T03:00:00.000Z', p: [['2026-10-16', 6.08, 6.08, 6.08], ['2026-10-20', 7, 7.23, 7.8], ['2026-10-27', 5.8, 6.37, 6.6]] };
  poner('2026-10-18', [['2026-10-15', 5.61], ['2026-10-16', 6.08], ['2026-10-17', 6.5], ['2026-10-18', 6.8]], pr16);
  assert.strictEqual(fr.hidden, false); assert.strictEqual(fr.className, 'n5', 'rojo, como el renglón');
  for (const t of ['Río Paraná en rojo</b> · <span class="rbAlt">6,80 m</span> en Barranqueras (evacuación: 6,50 m)</p>', 'Islas y costa fuera de las defensas. ' + S('DEFENSAS_CORTA'), 'data-h="rio"', 'href="#t-rio"'])
    assert.ok(fr.innerHTML.includes(t), 'falta: ' + t + '\n' + fr.innerHTML);
  // Corta (19/10): sin el texto largo del renglón ni el pronóstico cuando el color no sale de él
  assert.ok(!fr.innerHTML.includes('superó el nivel') && !fr.innerHTML.includes('INA'), 'franja corta: ' + fr.innerHTML);
  assert.ok(!/alerta (roja|naranja|amarilla)|alerta del río/i.test(fr.innerHTML), 'no dice "alerta": los colores salen del INA');
  // Naranja por el pronóstico (caso del 13/10): lo dice así y el pronóstico no se repite
  poner('2026-10-13', [['2026-10-06', 4.27], ['2026-10-10', 4.88], ['2026-10-13', 5.27]], { emitido: '2026-10-13T03:00:00.000Z', p: [['2026-10-13', 5.2, 5.3, 5.4], ['2026-10-20', 6.75, 7.3, 7.55]] });
  assert.strictEqual(fr.className, 'n4');
  assert.ok(fr.innerHTML.includes('Río Paraná en naranja</b> · <span class="rbAlt">5,27 m</span> en Barranqueras (alerta: 6,00 m), creciendo · el INA prevé 7,30 m para el 20/10</p>') && (fr.innerHTML.match(/7,30 m/g) || []).length === 1, fr.innerHTML);
  // Solo la altura de hoy va destacada (24/10/2026), no la del pronóstico
  assert.strictEqual((fr.innerHTML.match(/class="rbAlt"/g) || []).length, 1, 'una sola altura destacada');
  // Ríos en verde: no hay franja
  poner('2026-10-18', [['2026-10-18', 4.0]], null);
  assert.strictEqual(fr.hidden, true);
  // Paraguay cerca de la alerta y creciendo: amarillo, con su zona y su sección, sin la frase de las defensas
  poner('2026-10-18', [['2026-10-18', 4.0]], null, [['2026-10-15', 5.7], ['2026-10-18', 6.1]]);
  assert.ok(!fr.hidden && fr.className === 'n3' && fr.innerHTML.includes('Río Paraguay en amarillo') && fr.innerHTML.includes('Puerto Bermejo a Isla del Cerrito')
    && fr.innerHTML.includes('href="#t-otros"') && !fr.innerHTML.includes(S('DEFENSAS_CORTA')), fr.innerHTML);
  assert.ok(fr.innerHTML.includes('Río Paraguay en amarillo</b> · <span class="rbAlt">6,10 m</span> en Puerto Bermejo'), 'el Paraguay también lleva su altura destacada: ' + fr.innerHTML);
  assert.ok(!S('DEFENSAS_CORTA').includes('no hace falta') && S('DEFENSAS_CORTA').includes('seguí los avisos oficiales'), 'la frase corta no dice menos que lo oficial');
  delete elementos.rioBanda;
  S(`D.prono={datos:null};D.paraguay={datos:null};D.rio={datos:null}`);
  // Se pinta con lo demás, debajo del cartel informativo y antes del mapa; "Ahora en el Chaco" usa el mismo título y la misma zona
  assert.ok(codigo.includes("seguro(pintarRioBanda,['rio','prono','paraguay'])"));
  assert.ok(html.indexOf('class="aviso info"') < html.indexOf('id="rioBanda"') && html.indexOf('id="rioBanda"') < html.indexOf('id="t-mapa"'));
  assert.ok(codigo.includes("txt:'<b>'+rioTit(rio,r)+'</b> · '+RIO_ZONA[rio]"));
});

prueba('río Paraguay en Puerto Bermejo: colores según altura y tendencia', () => {
  const par = (hoy, obs) => S(`hoy='${hoy}';LISTO=true;D.paraguay={datos:{obs:${JSON.stringify(obs)}},vivo:true,t:new Date()};riesgoParaguay()`);
  assert.strictEqual(par('2027-03-10', [['2027-03-07', 3.6], ['2027-03-10', 3.6]]).c, 'verde');
  assert.strictEqual(par('2027-03-10', [['2027-03-07', 5.8], ['2027-03-10', 6.1]]).c, 'amarillo');   // cerca y creciendo
  assert.strictEqual(par('2027-03-10', [['2027-03-07', 6.1], ['2027-03-10', 6.1]]).c, 'verde');      // cerca pero estable
  assert.strictEqual(par('2027-03-10', [['2027-03-10', 6.5]]).c, 'amarillo');
  assert.strictEqual(par('2027-03-10', [['2027-03-10', 7.0]]).c, 'rojo');
  assert.strictEqual(par('2027-03-10', [['2027-03-06', 7.2]]).c, 'gris');                             // lectura de hace 4 días
  assert.strictEqual(S(`D.paraguay={datos:null};riesgoParaguay()`).c, 'gris');
  // El Bermejo no tiene niveles oficiales: se pinta sin la cuenta de "le faltan"
  const b = S(`hoy='2027-03-10';LISTO=true;D.bermejo={datos:{obs:[['2027-03-07',2.2],['2027-03-10',2.5]],hora:'2027-03-10T12:00:00Z'},vivo:true,t:new Date()};bloqueOtro('bermejo')`);
  assert.ok(b.includes('no publica niveles de alerta')); assert.ok(b.includes('creciendo')); assert.ok(!b.includes('NaN'));
  // Fecha de la lectura, debajo del número grande. El Paraná y el Paraguay traen la medianoche como hora (no es la de
  // la medición): va solo el día. El Bermejo es una estación automática: la hora es real y se muestra.
  const lc = (h, dt, dia) => S(`hoy='${h}';lecturaCorta(${JSON.stringify(dt)},{dia:'${dia}'})`);
  assert.strictEqual(lc('2026-10-23', { hora: '2026-10-22T03:00:00.000Z' }, '2026-10-22'), '<p class="lectura">Medido ayer, jueves 22/10.</p>');
  assert.strictEqual(lc('2026-10-22', { hora: '2026-10-22T03:00:00.000Z' }, '2026-10-22'), '<p class="lectura">Medido hoy.</p>');
  assert.strictEqual(lc('2026-10-23', {}, '2026-10-20'), '<p class="lectura">Medido el martes 20/10.</p>');
  assert.strictEqual(lc('2026-10-23', { hora: '2026-10-23T08:00:00.000Z' }, '2026-10-23'), '<p class="lectura">Medido hoy a las 5 h.</p>');
  assert.ok(b.includes('<p class="lectura">Medido hoy a las 9 h.</p>'), 'el Bermejo la muestra debajo del número, con su hora');
  // En la letra chica, solo cuándo la cargó el INA (sin repetir la fecha)
  assert.strictEqual(S(`lecturaTxt({hora:'2026-10-22T03:00:00.000Z',act:'2026-10-22T13:31:03.644Z'})`), 'El INA la cargó el 22/10, 10:31 h.');
  assert.strictEqual(S(`lecturaTxt({hora:'2026-10-22T03:00:00.000Z'})`), '');
  assert.strictEqual(S(`lecturaTxt({hora:'2026-10-23T08:00:00.000Z',act:'2026-10-23T10:01:07.762Z'})`), '');
  assert.ok(!html.includes('Última lectura: la del') && !html.includes("'Última lectura: '+(D.rio.datos.hora?"), 'la fecha no se repite abajo');
  // Cuadritos: sin "En 3 días" (lo dice la frase de arriba); el máximo, solo si no es la lectura de hoy
  assert.ok(!b.includes('En 3 días') && !b.includes('Máximo del período'), 'Bermejo: el máximo es la lectura de hoy');
  const b2 = S(`hoy='2027-03-10';LISTO=true;D.bermejo={datos:{obs:[['2027-03-07',2.8],['2027-03-10',2.5]]},vivo:true,t:new Date()};bloqueOtro('bermejo')`);
  assert.ok(b2.includes('Máximo del período') && b2.includes('2,80 m (7/3)'), 'si ya bajó del pico, el máximo sí aparece');
});

prueba('SMN: piso del color y franjas que ya pasaron', () => {
  S(`hoy='2026-10-07';SMN={emitido:'2026-10-07T03:00:00Z',capturado:'2026-10-07T03:00:00Z',fechas:['2026-10-07','2026-10-08'],
     areas:GEO.mun.map((m,i)=>i),alertas:{0:[['2026-10-07',41,3,3,0,0]],1:[['2026-10-08',37,0,0,5,0]],2:[['2026-10-07',41,0,4,0,0]]}}`);
  S('horaAR=()=>5');
  // Desde el 12/11/2026 el mapa toma el color del SMN tal cual (posición en NIVELES)
  assert.strictEqual(S('pisoSMN(0).n'), 1);            // amarilla: amarillo
  assert.strictEqual(S('pisoSMN(1).n'), 3);            // roja: rojo
  assert.strictEqual(S('pisoSMN(2).n'), 2);            // naranja: naranja
  assert.strictEqual(S('pisoSMN(3)'), null);
  assert.strictEqual(S('NIVELES[pisoSMN(2).n]'), 'naranja');
  assert.ok(S('pisoTxt(pisoSMN(2))').endsWith('por eso está en naranja.'));
  assert.strictEqual(S('colorDe(2).c'), 'naranja', 'en el mapa, la alerta naranja pinta naranja');
  assert.strictEqual(S('colorDe(0).c'), 'amarillo'); assert.strictEqual(S('colorDe(1).c'), 'rojo');
  S('horaAR=()=>7');                                   // terminó la madrugada, sigue la mañana
  assert.deepStrictEqual(Array.from(S('smnDe(0)[0].fr')), ['mañana']);
  S('horaAR=()=>13');                                  // la alerta de hoy ya pasó
  assert.strictEqual(S('pisoSMN(0)'), null);
  assert.strictEqual(S('pisoSMN(2)'), null);
  assert.strictEqual(S('pisoSMN(1).n'), 3);            // la de mañana sigue
});

prueba('copia del servidor: solo si es reciente y tiene la forma esperada', () => {
  const d = min => S(`delServidor('yacy',{datos:{yacy:{t:new Date(Date.now()-${min}*60e3).toISOString(),obs:[['2026-10-07',20000]]}}})`);
  assert.ok(d(30));
  assert.strictEqual(d(130), null);
  assert.strictEqual(S(`delServidor('yacy',{datos:{yacy:{t:new Date().toISOString(),obs:[['a',1]]}}})`), null);
  assert.strictEqual(S(`delServidor('yacy',{datos:{yacy:{t:new Date().toISOString(),obs:[['2026-10-07',-5]]}}})`), null);
  assert.strictEqual(S(`delServidor('yacy',{})`), null);
  assert.strictEqual(S(`delServidor('yacy',null)`), null);
});

prueba('El Niño: el dato del servidor no puede ser más viejo que el cargado a mano', () => {
  const u = S('ONI[ONI.length-1]');
  S(`SRV={datos:{oni:{t:new Date().toISOString(),v:[['2020','ene-mar',0.1],['2020','feb-abr',0.2],['2020','mar-may',0.3]]}}}`);
  assert.strictEqual(S('oniServidor()'), null);
  S(`SRV={datos:{oni:{t:new Date().toISOString(),v:[['2020','ene-mar',0.1],['2020','feb-abr',0.2],['${u[0]}','${u[1]}',${u[2]}]]}}}`);
  assert.ok(S('oniServidor()'));
  S(`SRV={datos:{oni:{t:new Date().toISOString(),v:[['2020','ene-mar',0.1],['2020','feb-abr',0.2],['2099','<b>','x']]}}}`);
  assert.strictEqual(S('oniServidor()'), null);
});

prueba('datos raros: no pasan la revisión de forma y no traban la página', () => {
  assert.ok(S(`FORMA.rio({obs:[['2026-10-06',4.27]],hora:'2026-10-06T12:00:00Z',act:null})`));
  assert.strictEqual(S(`FORMA.rio({obs:[['2026-10-06',4.27]],hora:'basura'})`), false);
  assert.strictEqual(S(`FORMA.rio({obs:[['ayer',4.27]]})`), false);
  assert.strictEqual(S(`FORMA.rio({obs:[['2026-10-06','4']]})`), false);
  // Una sección que falla no corta a las demás, y el dato que la rompió se descarta
  S(`D.rio={datos:{obs:[['2026-10-06',4.27]]},vivo:true,t:new Date()};var pasos=0;seguro(()=>{pasos++;if(D.rio.datos)throw new Error('x')},['rio'])`);
  assert.strictEqual(S('pasos'), 2); assert.strictEqual(S('D.rio.datos'), null);
});

prueba('lluvia: la copia del servidor tiene que ser de hoy', () => {
  const dias = h => Array.from({ length: 14 }, (_, i) => S(`masDias('${h}',${i - 7})`));
  const copia = h => S(`hoy='2026-10-07';delServidor('lluvia',{datos:{lluvia:{t:new Date().toISOString(),dias:${JSON.stringify(dias(h))},mm:LOCS.map(()=>Array(14).fill(1))}}})`);
  assert.ok(copia('2026-10-07'));
  assert.strictEqual(copia('2026-10-06'), null);
});

prueba('SMN: si el informe lleva más de 3 horas sin renovar, se avisa', () => {
  const m = h => S(`SMN={capturado:new Date(Date.now()-${h}*36e5).toISOString()};smnMeta()`);
  assert.ok(!m(1).includes('sin renovar'));
  assert.ok(m(5).includes('sin renovar'));
  S('SMN=SMN_VACIO');
});

prueba('SMN: la franja dice para qué día es la alerta y muestra solo hoy y 2 días más, como la página del SMN', () => {
  S("hoy='2026-10-18'");
  assert.strictEqual(S("smnDiasTxt(new Set(['2026-10-20']))"), 'el martes 20/10');
  assert.strictEqual(S("smnDiasTxt(new Set(['2026-10-19','2026-10-18']))"), 'hoy y mañana');
  S(`SMN={emitido:'2026-10-18T20:00:00Z',capturado:new Date().toISOString(),fechas:['2026-10-18','2026-10-19','2026-10-20','2026-10-21'],areas:GEO.mun.map(()=>0),alertas:{0:[['2026-10-20',41,0,0,3,0,1],['2026-10-21',41,0,0,3,0,1]]}}`);
  assert.strictEqual(S('smnDe(0).map(a=>a.dia).join()'), '2026-10-20', 'el cuarto día queda afuera');
  S("SMN.alertas={0:[['2026-10-21',37,0,0,4,0,0]]}");
  assert.strictEqual(S('smnDe(0).length'), 0);
  S('SMN=SMN_VACIO');
});

/* ---------- script de Google ---------- */
const gs = vm.createContext({ console, JSON, Math, Date, Number, String, Array, Error, RegExp, isFinite, isNaN });
vm.runInContext(fs.readFileSync(path.join(raiz, 'apps-script', 'alertas-smn-apps-script.gs'), 'utf8'), gs);

prueba('script: los centros coinciden con los municipios del mapa', () => {
  const mun = S('GEO.mun.map(m=>[m[2],m[3]])'), cen = vm.runInContext('CENTROS', gs);
  assert.strictEqual(cen.length, mun.length);
  cen.forEach((c, i) => { assert.ok(Math.abs(c[0] - mun[i][0]) < 0.011 && Math.abs(c[1] - mun[i][1]) < 0.011, 'municipio ' + i); });
  assert.deepStrictEqual(JSON.parse(JSON.stringify(vm.runInContext('LOCS', gs))), JSON.parse(JSON.stringify(S('LOCS.map(l=>[l.lat,l.lon])'))));
});

prueba('script: punto dentro de un polígono', () => {
  const cuadro = [[-26, -61], [-26, -59], [-28, -59], [-28, -61]];
  assert.strictEqual(gs.dentro([-27, -60], cuadro), true);
  assert.strictEqual(gs.dentro([-25, -60], cuadro), false);
});

prueba('script: alerta CAP con la corrección de 3 horas y franjas', () => {
  const xml = '<alert><status>Actual</status><msgType>Alert</msgType><sent>2026-10-07T09:00:00-03:00</sent><info><event>Tormentas</event><severity>Severe</severity>' +
    '<onset>2026-10-07T15:00:00-03:00</onset><expires>2026-10-07T21:00:00-03:00</expires><area><polygon>-20,-70 -20,-50 -35,-50 -35,-70</polygon></area></info></alert>';
  const c = gs.leerCap(xml);
  assert.strictEqual(c.nivel, 4); assert.strictEqual(c.ev, 41);
  const j = gs.armar([c], '2026-10-07', new Date('2026-10-07T13:00:00Z'));
  // 15 a 21 rotulado -03:00 son en realidad las 12 a 18 de Argentina: solo la tarde
  assert.deepStrictEqual(JSON.parse(JSON.stringify(j.alertas[0])), [['2026-10-07', 41, 0, 0, 4, 0, 0]]);
  // Si la descripción nombra granizo y ráfagas, queda anotado (1 + 2) en el último lugar.
  const c2 = gs.leerCap(xml.replace('<event>', '<description>Tormentas con granizo de diversos tamaños y ráfagas intensas.</description><event>'));
  assert.strictEqual(c2.extra, 3);
  assert.strictEqual(gs.armar([c, c2], '2026-10-07', new Date('2026-10-07T13:00:00Z')).alertas[0][0][6], 3);
  assert.strictEqual(j.areas.length, 70);
});

prueba('script: tabla ONI de la NOAA', () => {
  const t = 'SEAS  YR   TOTAL   ANOM\n DJF 2026  26.10  -0.40\n JFM 2026  26.50  -0.10\n FMA 2026  27.30   0.11\n MAM 2026  27.90   0.46\n' +
    ' AMJ 2026  28.30   0.95\n MJJ 2026  28.50   1.39\n JJA 2026  28.60   1.80\n JAS 2026  28.80   2.16\n';
  const o = JSON.parse(JSON.stringify(gs.leerOni(t)));
  assert.strictEqual(o.v.length, 6);
  assert.deepStrictEqual(o.v[5], ['2026', 'jul-sep', 2.16]);
  assert.deepStrictEqual(o.v[0], ['2026', 'feb-abr', 0.11]);
  assert.throws(() => gs.leerOni('<html>error</html>'));
});

prueba('script: río, una lectura por día en hora de Argentina', () => {
  const r = JSON.parse(JSON.stringify(gs.normRio([
    { timestart: '2026-10-06T03:00:00.000Z', valor: 4.5 }, { timestart: '2026-10-05T03:00:00.000Z', valor: 4.4 },
    { timestart: '2026-10-06T15:00:00.000Z', valor: 4.6, timeupdate: '2026-10-06T16:00:00.000Z' }, { timestart: '2026-10-06T16:00:00.000Z', valor: 99 }
  ])));
  assert.deepStrictEqual(r.obs, [['2026-10-05', 4.4], ['2026-10-06', 4.6]]);
  assert.strictEqual(r.hora, '2026-10-06T15:00:00.000Z');
  assert.throws(() => gs.normRio([]));
});

prueba('pronóstico del INA: lo que arma el script lo acepta el sitio', () => {
  const f = (dia, valor, qualifier) => ({ timestart: dia + 'T03:00:00.000Z', timeend: dia + 'T03:00:00.000Z', valor, qualifier });
  const crudo = { id: 1, forecast_date: '2026-10-06T03:00:00.000Z', cal_id: 289, series: [{ series_id: 3523, pronosticos: [
    f('2026-10-20', 5.55, 'medio'), f('2026-10-13', 5.7, 'superior'), f('2026-10-13', 4.9, 'inferior'), f('2026-10-13', 5.34, 'medio'),
    f('2026-10-20', 6, 'superior'), f('2026-10-27', 99, 'medio'), f('2026-10-27', 5.8, 'superior'), f('2026-11-03', 5.1, 'medio')] }] };
  const g = JSON.parse(JSON.stringify(gs.normProno(crudo)));
  assert.strictEqual(g.emitido, '2026-10-06T03:00:00.000Z');
  // ordenado por fecha; sin mínimo o máximo se usa el valor central; un valor imposible descarta esa fecha
  assert.deepStrictEqual(g.p, [['2026-10-13', 4.9, 5.34, 5.7], ['2026-10-20', 5.55, 5.55, 6], ['2026-11-03', 5.1, 5.1, 5.1]]);
  assert.ok(S(`FORMA.prono(${JSON.stringify(g)})`));
  assert.strictEqual(S(`FORMA.prono({emitido:'2026-10-06T03:00:00.000Z',p:[['2026-10-13',4.9,'5.34',5.7]]})`), false);
  assert.strictEqual(S(`FORMA.prono({p:[['2026-10-13',4.9,5.34,5.7]]})`), false);
  assert.throws(() => gs.normProno({ forecast_date: '2026-10-06T03:00:00.000Z', series: [] }));
  assert.throws(() => gs.normProno({ series: [{ pronosticos: [f('2026-10-13', 5, 'medio')] }] }));
});

prueba('script: si una fuente falla queda la copia anterior y las demás siguen', () => {
  const lluvia = n => JSON.stringify(Array.from({ length: n }, () => ({ daily: { time: ['2026-10-07'], precipitation_sum: [null] } })));
  const pedir = url => url.indexOf('ina.gob.ar') >= 0 ? { codigo: 500, texto: '' }
    : url.indexOf('noaa') >= 0 ? { codigo: 200, texto: 'no es la tabla' }
    : { codigo: 200, texto: lluvia(url.split('latitude=')[1].split('&')[0].split(',').length) };
  const d = JSON.parse(JSON.stringify(gs.leerExtras('2026-10-07', new Date('2026-10-07T12:00:00Z'), { rio: { obs: [['2026-10-06', 4.6]], t: 'antes' } }, pedir)));
  assert.strictEqual(d.lluvia.mm.length, 6); assert.strictEqual(d.municipios.mm.length, 70);
  assert.strictEqual(d.lluvia.mm[0][0], 0);
  assert.strictEqual(d.rio.t, 'antes'); assert.ok(d.errores.rio); assert.ok(d.errores.oni); assert.strictEqual(d.oni, undefined);
  assert.ok(d.errores.prono); assert.strictEqual(d.prono, undefined);
  assert.strictEqual(d.lluvia.t, '2026-10-07T12:00:00.000Z'); assert.ok(d.errores.yacy);
});

prueba('script: alerta oficial por municipio, lectura por hora de los puertos y localidades con alerta (12/11/2026), sin direcciones en el repositorio', () => {
  // Las direcciones van en las propiedades del script: sin ellas, no se piden (y nada se rompe).
  assert.strictEqual(gs.fuentesExtra('2026-11-12', new Date(), {}).length, 10);
  assert.deepStrictEqual(JSON.parse(JSON.stringify(gs.fuentesExtra('2026-11-12', new Date(), { oficial: 'https://x/a', rios: 'https://x/b' }).slice(0, 2).map(f => f.k))), ['oficial', 'puertos']);
  // Nivel oficial: por nombre (con o sin tildes), solo el nivel; menos de 60 municipios reconocidos es un error
  const lista = JSON.parse(JSON.stringify(gs.MUNICIPIOS)).map(m => ({ municipio: m, nivel_vigente: null, evacuados_personas: 9 }));
  lista[lista.findIndex(x => x.municipio === 'Barranqueras')].nivel_vigente = 'Rojo';
  lista[lista.findIndex(x => x.municipio === 'Colonia Benítez')] = { municipio: 'Colonia Benitez', nivel_vigente: 'Naranja' };
  lista[lista.findIndex(x => x.municipio === 'Basail')].nivel_vigente = 'Amarillo';
  lista[lista.findIndex(x => x.municipio === 'Misión Nueva Pompeya')] = { municipio: 'Nueva Pompeya', nivel_vigente: 'Amarilla' };
  const o = JSON.parse(JSON.stringify(gs.normOficial({ municipios: lista })));
  assert.strictEqual(Object.keys(o.mun).length, 70); assert.deepStrictEqual(Object.keys(o), ['mun'], 'nada de evacuados');
  assert.deepStrictEqual([o.mun['Barranqueras'], o.mun['Colonia Benítez'], o.mun['Basail'], o.mun['Resistencia'], o.mun['Misión Nueva Pompeya']], [3, 2, 1, 0, 1]);
  assert.throws(() => gs.normOficial({ municipios: lista.slice(0, 50) })); assert.throws(() => gs.normOficial({}));
  // Puertos: Barranqueras del Paraná, hora de la Argentina
  const pref = JSON.parse(JSON.stringify(gs.normPuertos({ features: [{ properties: { estacion: 'Barranqueras', rio: 'Paraguay', altura_m: 1, fecha_hora: '2026-11-12 12:00:00' } },
    { properties: { estacion: 'Barranqueras', rio: 'Paraná', altura_m: 6.641, fecha_hora: '2026-11-12 12:00:00' } }] })));
  assert.deepStrictEqual([pref.v, pref.hora], [6.64, '2026-11-12T15:00:00.000Z']);
  assert.deepStrictEqual(pref.est, [['Barranqueras', 'Paraguay', 1, '2026-11-12T15:00:00.000Z', null, null], ['Barranqueras', 'Paraná', 6.64, '2026-11-12T15:00:00.000Z', null, null]], 'todas las estaciones');
  const e2 = JSON.parse(JSON.stringify(gs.normPuertos({ features: [{ properties: { estacion: 'Barranqueras', rio: 'Paraná', altura_m: 6.64, fecha_hora: '2026-11-12 12:00:00', situacion_umbral: 'EVACUACION', variacion_24h_cm: -1 } },
    { properties: { estacion: 'Las Palmas', rio: 'Paraguay', altura_m: 6.66, fecha_hora: '2026-11-12 14:00:00', situacion_umbral: 'ALERTA', variacion_24h_cm: 0 } },
    { properties: { estacion: 'Eldorado', rio: 'Paraná', altura_m: 18.8, fecha_hora: '2026-11-12 12:00:00', situacion_umbral: 'SIN_UMBRAL', variacion_24h_cm: -20 } },
    { properties: { estacion: 'Vieja', rio: 'Paraná', altura_m: 3, fecha_hora: '2026-11-01 12:00:00', desactualizado: true } }] }).est));
  assert.deepStrictEqual(e2.map(x => [x[0], x[4], x[5]]), [['Barranqueras', 2, -1], ['Las Palmas', 1, 0], ['Eldorado', null, -20]], 'situación y cambio; las desactualizadas no');
  // Localidades con alerta: solo nombre, nivel, lugar y motivo
  const lc = JSON.parse(JSON.stringify(gs.normLocalidades({ reporte: { fecha_reporte: '2026-11-12', hora_referencia: '08:00:00', nivel_general: 'ROJA', vigente: true },
    features: [{ properties: { nombre_reportado: 'Isla Soto (referencia aprox.)', nombre_resuelto: 'Isla Soto (referencia aprox.)', nivel: 'ROJA', descripcion: 'EVACUACIÓN Río Paraná: 6,65 m', indicador: 'HIDROLÓGICO', recomendacion: 'interna', observaciones: 'interna' }, geometry: { type: 'Point', coordinates: [-58.8331, -27.8372] } },
      { properties: { nombre_reportado: 'X', nivel: 'VERDE' }, geometry: { type: 'Point', coordinates: [-58, -27] } }] })));
  assert.deepStrictEqual(lc, { dia: '2026-11-12', hora: '08:00', niv: 3, vigente: true, loc: [['Isla Soto', 3, -27.837, -58.833, 'río Paraná']] });
  assert.throws(() => gs.normLocalidades({ features: [] }));
  // Pluviómetros (13/11/2026): la semana por lugar; la lista de lugares se guarda y crece; la primera vez se siembra con 40 días.
  const dias7 = ['2026-11-07', '2026-11-08', '2026-11-09', '2026-11-10', '2026-11-11', '2026-11-12', '2026-11-13'];
  const pt = (n, mm, lo, la) => ({ properties: { nombre: n, mm, fecha: 'x', fuente: 'no se guarda', id: 1 }, geometry: { type: 'Point', coordinates: [lo, la] } });
  const pv = JSON.parse(JSON.stringify(gs.normPluvio([{ features: [pt('Villa Berthet', 25, -60.41, -27.29), pt('Haumonia', 8, -60.18, -27.51)], meta: { ultima_fecha: '2026-11-12' } },
    { features: [pt('Haumonia', 2.04, -60.18, -27.51), pt('Mala', -3, -60, -27)] }, { features: [pt('Resistencia', 40, -58.98, -27.45)] }],
    ['2026-11-12', '2026-11-13', '2026-10-30'], dias7, { lug: [['Charata', -27.2, -61.2, [1, 1, 1, 1, 1, 1, 1]]] })));
  assert.deepStrictEqual(pv, { dias: dias7, ult: '2026-11-12', lug: [['Charata', -27.2, -61.2, [0, 0, 0, 0, 0, 0, 0]], ['Villa Berthet', -27.29, -60.41, [0, 0, 0, 0, 0, 25, 0]],
    ['Haumonia', -27.51, -60.18, [0, 0, 0, 0, 0, 8, 2]], ['Resistencia', -27.45, -58.98, [0, 0, 0, 0, 0, 0, 0]]] }, 'lluvia por día; lo de antes de la semana solo suma el lugar; sin la fuente');
  assert.throws(() => gs.normPluvio([{ error: 'falta parametro fecha' }], ['2026-11-13'], dias7, null));
  const fp = gs.fuentesExtra('2026-11-13', new Date(), { pluvio: 'https://x/p' }, {}).filter(f => f.k === 'pluvio')[0];
  assert.ok(fp.urls.length === 40 && fp.urls[39] === 'https://x/p?fecha=2026-11-13' && fp.urls[0] === 'https://x/p?fecha=2026-10-05', 'sin lista de lugares: 40 días');
  const lug20 = Array.from({ length: 20 }, (v, i) => ['L' + i, -27, -60, [0, 0, 0, 0, 0, 0, 0]]);
  assert.strictEqual(gs.fuentesExtra('2026-11-13', new Date(), { pluvio: 'https://x/p' }, { pluvio: { lug: lug20 } }).filter(f => f.k === 'pluvio')[0].urls.length, 7, 'con la lista: solo la semana');
  const lx = gs.leerExtras('2026-11-13', new Date(), {}, u => /fecha=2026-11-12/.test(u) ? { codigo: 200, texto: JSON.stringify({ features: [pt('Quitilipi', 12, -60.22, -26.87)] }) } : /fecha=/.test(u) ? { codigo: 200, texto: '{"features":[]}' } : { codigo: 500, texto: '' }, { pluvio: 'https://x/p' });
  assert.deepStrictEqual(JSON.parse(JSON.stringify(lx.pluvio.lug)), [['Quitilipi', -26.87, -60.22, [0, 0, 0, 0, 0, 12, 0]]], 'leerExtras pide un día por pedido');
  // 13/11/2026: si un día no responde (o tira "Address unavailable"), se usan los demás; el error no lleva la dirección
  const lx2 = gs.leerExtras('2026-11-13', new Date(), {}, u => { if (/fecha=2026-11-10/.test(u)) throw new Error('Address unavailable: ' + u); return /fecha=2026-11-12/.test(u) ? { codigo: 200, texto: JSON.stringify({ features: [pt('Quitilipi', 12, -60.22, -26.87)] }) } : /fecha=/.test(u) ? { codigo: 200, texto: '{"features":[]}' } : { codigo: 500, texto: '' }; }, { pluvio: 'https://x/p' });
  assert.ok(lx2.pluvio && lx2.pluvio.lug.length === 1 && /^1 de 40 pedidos sin respuesta$/.test(lx2.errores.pluvio), 'un día que falla no tira todos');
  const lx3 = gs.leerExtras('2026-11-13', new Date(), {}, u => { throw new Error('Address unavailable: ' + u); }, { oficial: 'https://secreto.example/api?x=1' });
  assert.ok(!JSON.stringify(lx3.errores).includes('http') && !JSON.stringify(lx3.errores).includes('secreto'), 'los errores no publican direcciones');
  assert.deepStrictEqual(JSON.parse(JSON.stringify(gs.fuentesExtra('2026-11-12', new Date(), { loc: 'https://x/c' }).slice(0, 1).map(f => f.k))), ['localidades']);
  assert.throws(() => gs.normPuertos({ features: [{ properties: { estacion: 'Barranqueras', rio: 'Paraná', altura_m: 66, fecha_hora: '2026-11-12 12:00:00' } }] }));
  const rio = { obs: [['2026-11-11', 6.7], ['2026-11-12', 6.66]], act: 'a', hora: '2026-11-12T03:00:00.000Z', t: 't' }, ahora = new Date('2026-11-12T16:00:00Z');
  assert.deepStrictEqual(JSON.parse(JSON.stringify(gs.aplicarPuerto(rio, pref, ahora))), { obs: [['2026-11-11', 6.7], ['2026-11-12', 6.64]], act: 'a', hora: '2026-11-12T15:00:00.000Z', pna: true, t: 't' }, 'mismo día: la reemplaza, con su hora');
  assert.deepStrictEqual(JSON.parse(JSON.stringify(gs.aplicarPuerto({ ...rio, obs: [['2026-11-11', 6.7]] }, pref, ahora).obs)), [['2026-11-11', 6.7], ['2026-11-12', 6.64]], 'día nuevo: se suma');
  assert.strictEqual(gs.aplicarPuerto(rio, pref, new Date('2026-11-14T12:00:00Z')), rio, 'vieja: no se usa');
  assert.strictEqual(rio.obs[1][1], 6.66, 'no toca la serie original');
  // leerExtras: la lectura por hora entra en la serie del Paraná
  const pedir = url => url === 'https://x/b' ? { codigo: 200, texto: JSON.stringify({ features: [{ properties: { estacion: 'Barranqueras', rio: 'Paraná', altura_m: 6.64, fecha_hora: '2026-11-12 12:00:00' } }] }) }
    : url.indexOf('/series/20/') >= 0 ? { codigo: 200, texto: JSON.stringify([{ timestart: '2026-11-12T03:00:00.000Z', valor: 6.66 }]) } : { codigo: 500, texto: '' };
  const d = JSON.parse(JSON.stringify(gs.leerExtras('2026-11-12', ahora, {}, pedir, { rios: 'https://x/b' })));
  assert.deepStrictEqual([d.rio.obs, d.rio.pna, d.puertos.v], [[['2026-11-12', 6.64]], true, 6.64]);
  // El repositorio es público: ninguna dirección de las fuentes oficiales. El patrón va codificado.
  const archivos = require('child_process').execSync('git ls-files', { cwd: path.join(__dirname, '..') }).toString().split('\n').filter(f => f && !/\.(png|jpg|ico|woff2?|ttf|keystore|zip|aab)$/.test(f));
  const malas = archivos.filter(f => { const t = fs.readFileSync(path.join(__dirname, '..', f), 'utf8'); return new RegExp(Buffer.from('YXBhY2hhY298c2dhZHJ8c2l0XC5jaGFjb1wuZ29iXC5hci8oYXBpfGdlb3NlcnZlcnxwdWJsaWMp', 'base64').toString(), 'i').test(t); });
  assert.deepStrictEqual(malas, [], 'archivos con direcciones de fuentes oficiales');
});

prueba('mapa: con la alerta oficial al día, ese nivel reemplaza al cálculo con el Paraná (12/11/2026)', () => {
  const idx = n => S(`GEO.mun.findIndex(m=>m[0]==='${n}')`);
  const CB = idx('Colonia Benítez'), BA = idx('Basail'), EP = idx('Puerto Eva Perón'), CH = idx('Charata');
  const col = (ofi, h) => JSON.parse(S(`hoy='2026-11-12';LISTO=true;SMN=SMN_VACIO;
    D.rio={datos:{obs:[['2026-11-12',6.66]]},vivo:true,t:new Date()};D.prono={datos:null};
    M.R=LOCS.map(()=>({c:'verde',et:'Verde',por:'x'}));M.est=Object.fromEntries(GEO.mun.map((m,i)=>[i,{c:'verde',ll:{cayo:0,viene:0,max:0}}]));M.tEst=Date.now();M.todos='listo';
    D.oficial=${ofi ? `{datos:{mun:${JSON.stringify(ofi)}},vivo:true,t:new Date(Date.now()-${h || 0}*36e5)}` : '{datos:null}'};
    (()=>{const r=JSON.stringify([${CB},${BA},${EP},${CH}].map(i=>{const k=colorDe(i);return [k.c,!!(k.rio&&k.rio.ofi)]}));D.oficial={datos:null};D.rio={datos:null};return r})()`));
  const ofi = { 'Colonia Benítez': 2, 'Basail': 2, 'Puerto Eva Perón': 1, 'Charata': 0 };
  assert.deepStrictEqual(col(ofi), [['naranja', true], ['naranja', true], ['amarillo', true], ['verde', false]], 'como la alerta oficial');
  assert.deepStrictEqual(col(null), [['rojo', false], ['amarillo', false], ['verde', false], ['verde', false]], 'sin el dato oficial: el cálculo con el Paraná');
  assert.deepStrictEqual(col(ofi, 30), col(ofi), 'con más de 24 horas sigue la última lectura (13/11/2026)');
  assert.ok(S(`FORMA.oficial({mun:Object.fromEntries(GEO.mun.map(m=>[m[0],0]))})`) && !S(`FORMA.oficial({mun:{a:1}})`) && !S(`FORMA.oficial({mun:Object.fromEntries(GEO.mun.map(m=>[m[0],5]))})`));
  assert.ok(codigo.includes("['lluvia','rio','yacy','prono','paraguay','bermejo','pronoPy','medida','oficial','puertos','localidades','pluvio'].map(k=>cargar(k).then(pintar))"));
  // Localidades con alerta: cada una en su municipio (las islas, en el más cercano); solo con el informe de hoy o de ayer
  const ll = [['Isla del Cerrito', -27.293, -58.618, 'Isla del Cerrito'], ['Puerto Antequeras', -27.443, -58.85, 'Colonia Benítez'], ['Isla Santa Rosa', -27.483, -58.916, 'Barranqueras'],
    ['Puerto Bermejo Nuevo', -26.908, -58.542, 'Puerto Bermejo'], ['Margarita Belén', -27.259, -58.97, 'Margarita Belén'], ['Lejos', -30, -50, null]];
  assert.deepStrictEqual(ll.map(x => S(`(i=>i<0?null:GEO.mun[i][0])(munDeLL(${x[1]},${x[2]}))`)), ll.map(x => x[3]));
  const locT = d => S(`hoy='2026-11-12';D.localidades={datos:{dia:'${d}',hora:'08:00',niv:3,vigente:true,loc:[['Puerto Antequeras',3,-27.443,-58.85,'río Paraná'],['Colonia Benítez',2,-27.329,-58.95,'río Paraná']]},vivo:true,t:new Date()};
    (()=>{const r=locInfo(GEO.mun.findIndex(m=>m[0]==='Colonia Benítez'));D.localidades={datos:null};return r})()`);
  const t1 = locT('2026-11-12');
  assert.ok(t1.includes('Localidades con alerta, por el río Paraná') && t1.indexOf('Puerto Antequeras') < t1.indexOf('>Colonia Benítez') && t1.includes('data-c="rojo"') && t1.includes('informe del 12/11, 08:00 h'), 'la roja primero');
  assert.ok(locT('2026-11-09').includes('Puerto Antequeras') && locT('2026-11-09').includes('informe del 9/11, 08:00 h'), 'informe viejo: sigue, con su fecha (13/11/2026)');
  assert.ok(codigo.includes('o.datos.vigente!==false?o.datos:null'), 'si la fuente dice que no está vigente, no se muestra');
  // Aclaración en la tarjeta solo si alguna localidad está más alta que su municipio (13/11/2026)
  assert.ok(t1.includes('class="mLocN"') && t1.includes('salen de informes distintos'), 'Puerto Antequeras (roja) más alta que Colonia Benítez sin dato del Monitoreo');
  const locO = n => S(`hoy='2026-11-12';D.oficial={datos:{mun:{'Colonia Benítez':${n}}},vivo:true,t:new Date()};D.localidades={datos:{dia:'2026-11-12',hora:'08:00',niv:3,vigente:true,loc:[['Puerto Antequeras',3,-27.443,-58.85,'río Paraná']]},vivo:true,t:new Date()};
    (()=>{const r=locInfo(GEO.mun.findIndex(m=>m[0]==='Colonia Benítez'));D.localidades={datos:null};D.oficial={datos:null};return r})()`);
  assert.ok(!locO(3).includes('mLocN') && locO(2).includes('mLocN'), 'con el municipio en rojo no hace falta aclarar; en naranja, sí');
  // Más estaciones, hora por hora: en "Otros ríos", en el orden en que baja el agua
  const est = S(`D.puertos={datos:{v:6.64,hora:new Date().toISOString(),est:[['Barranqueras','Paraná',6.64,new Date().toISOString(),2,-1],['Corrientes','Paraná',6.76,new Date().toISOString(),1,-1],['Las Palmas','Paraguay',6.66,new Date().toISOString(),1,0],['Eldorado','Paraná',18.8,new Date().toISOString(),null,-20],['Vieja','Paraná',1,'2026-01-01T00:00:00Z',0,0]]},vivo:true,t:new Date()};(()=>{const r=estacionesHora();D.puertos={datos:null};return r})()`);
  assert.ok(est.includes('Más estaciones, hora por hora') && est.indexOf('Río Paraguay') < est.indexOf('Río Paraná') && est.indexOf('Corrientes') < est.indexOf('Barranqueras') && est.includes(': evacuación') && !est.includes('Eldorado') && !est.includes('Vieja') && est.includes('−1 cm'.replace('−','-')), 'tabla');
  assert.ok(codigo.includes("'<p><b>Alerta '+['','amarilla','naranja','roja'][NIVELES.indexOf(k.c)]+' en el Monitoreo del Niño</b>'"), 'explica la alerta del Monitoreo del Niño');
});

prueba('mapa: Monitoreo del Niño (de entrada) o Servicio Meteorológico, solo criterios oficiales; sin el Monitoreo al día, el cálculo de antes (13/11/2026)', () => {
  const idx = n => S(`GEO.mun.findIndex(m=>m[0]==='${n}')`);
  const CB = idx('Colonia Benítez'), RE = idx('Resistencia'), CH = idx('Charata'), TP = idx('Taco Pozo');
  const ofi = Object.fromEntries(S('GEO.mun.map(m=>m[0])').map(n => [n, 0])); Object.assign(ofi, { 'Colonia Benítez': 2, 'Resistencia': 2, 'Barranqueras': 3, 'Margarita Belén': 1 });
  // Charata con alerta amarilla del SMN para hoy; Resistencia con lluvia "roja" de Open-Meteo (no cuenta en ninguno de los dos modos)
  const prep = (modo, conOfi, conSmn = true) => S(`hoy='2026-11-13';LISTO=true;horaAR=()=>5;MODO='${modo}';
    SMN=${conSmn ? `{emitido:'2026-11-13T03:00:00Z',capturado:new Date().toISOString(),fechas:['2026-11-13','2026-11-14','2026-11-15'],areas:GEO.mun.map((m,i)=>i),alertas:{${CH}:[['2026-11-13',41,3,3,0,0]]}}` : 'SMN_VACIO'};
    D.rio={datos:{obs:[['2026-11-13',6.61]]},vivo:true,t:new Date()};D.prono={datos:null};
    M.R=LOCS.map((l,j)=>({c:j===0?'rojo':'verde',et:'x',por:'x'}));M.est=Object.fromEntries(GEO.mun.map((m,i)=>[i,{c:'verde',ll:{cayo:0,viene:0,max:0}}]));M.tEst=Date.now();M.todos='listo';
    D.oficial=${conOfi ? `{datos:{mun:${JSON.stringify(ofi)}},vivo:true,t:new Date()}` : '{datos:null}'};''`);
  const cols = () => JSON.parse(S(`JSON.stringify([${CB},${RE},${CH},${TP}].map(i=>colorDe(i).c))`));
  prep('nino', true);
  assert.strictEqual(S('modoEf()'), 'nino');
  assert.deepStrictEqual(cols(), ['naranja', 'naranja', 'verde', 'verde'], 'Monitoreo: solo su nivel (ni la lluvia ni el SMN)');
  // Cuadrito del río (17/11/2026): con el Monitoreo elegido, en la costa con alerta oficial, la altura del Paraná a la vista
  const pqM = n => S(`porQue(${idx(n)},colorDe(${idx(n)}))`), cR = '<small>Río Paraná</small><span><i data-c="rojo"></i>6,61 m</span>';
  assert.ok(pqM('Barranqueras').includes(cR) && pqM('Resistencia').includes(cR) && pqM('Barranqueras').indexOf('Monitoreo del Niño') < pqM('Barranqueras').indexOf('Río Paraná'), pqM('Barranqueras'));
  assert.ok(!pqM('Charata').includes('Río Paraná') && !pqM('Puerto Vilelas').includes('Río Paraná'), 'fuera de la costa o sin alerta oficial, no va');
  // Agrupada por color (13/11/2026): un renglón por nivel, del más alto al más bajo, con los nombres que se tocan (data-m) y sin "Ver en el mapa"
  const semN = S('semOfi()');
  const gr = c => (semN.match(new RegExp('<li class="sGr" data-c="' + c + '">.*?</li>')) || [''])[0];
  assert.ok(semN.indexOf('data-c="rojo"') < semN.indexOf('data-c="naranja"') && semN.indexOf('data-c="naranja"') < semN.indexOf('data-c="amarillo"'), 'rojo, naranja, amarillo');
  assert.ok(gr('rojo').includes('Rojo <span class="sCant">(1)</span>') && gr('rojo').includes('>Barranqueras<'), gr('rojo'));
  assert.ok(gr('naranja').includes('(2)') && gr('naranja').indexOf('>Colonia Benítez<') < gr('naranja').indexOf('>Resistencia<') && gr('naranja').includes('data-m="' + CB + '"'), gr('naranja'));
  assert.ok(gr('amarillo').includes('>Margarita Belén<') && !semN.includes('Charata') && !semN.includes('vermapa') && (semN.match(/class="sMun"/g) || []).length === 4, semN);
  assert.ok(semN.includes('Los otros 66 municipios no tienen alerta en el Monitoreo del Niño.') && !semN.includes('d-sem-loc'), 'sin localidades, sin desplegable');
  // Las localidades con alerta, en un desplegable cerrado y recordado, agrupadas por municipio, con la fecha del informe y la aclaración de los dos informes
  const semL = S(`D.localidades={datos:{dia:'2026-11-13',hora:'08:00',niv:3,vigente:true,loc:[['Puerto Antequeras',3,-27.443,-58.85,'río Paraná'],['Colonia Benítez',2,-27.329,-58.95,'río Paraná']]},vivo:true,t:new Date()};(()=>{const r=semOfi();D.localidades={datos:null};return r})()`);
  assert.ok(semL.includes('<details class="det" id="d-sem-loc"><summary>Localidades con alerta (2)</summary>') && semL.includes('<b>Colonia Benítez:</b>') && semL.indexOf('Puerto Antequeras') < semL.indexOf('</i>Colonia Benítez')
    && semL.includes('data-c="rojo"') && semL.includes('(alerta roja)') && semL.includes('Informe del 13/11, 08:00 h') && semL.includes('salen de informes distintos'), semL);
  // También las localidades de municipios sin alerta en el Monitoreo, después y por nombre (13/11/2026)
  const semX = S(`D.localidades={datos:{dia:'2026-11-13',hora:'08:00',niv:3,vigente:true,loc:[['Isla Santa Rosa',1,-27.483,-58.916,'río Paraná'],['Isla del Cerrito',2,-27.293,-58.618,'río Paraná'],['Puerto Antequeras',3,-27.443,-58.85,'río Paraná']]},vivo:true,t:new Date()};(()=>{const r=semOfi();D.localidades={datos:null};return r})()`);
  assert.ok(semX.includes('Localidades con alerta (3)') && semX.indexOf('<b>Barranqueras:</b>') < semX.indexOf('<b>Colonia Benítez:</b>') && semX.indexOf('<b>Colonia Benítez:</b>') < semX.indexOf('<b>Isla del Cerrito:</b>'), 'Barranqueras (con alerta) primero; Isla del Cerrito (sin alerta) al final');
  // Tocar un nombre de la lista vuelve el mapa al Monitoreo del Niño (13/11/2026)
  assert.ok(codigo.includes(`const bn=document.querySelector('.modo [data-modo="nino"]');if(bn&&MODO!=='nino'&&ofiDatos())bn.click();elegir(i,true);`), 'vuelve al Monitoreo');
  prep('smn', true);
  assert.strictEqual(S('modoEf()'), 'smn');
  assert.deepStrictEqual(cols(), ['verde', 'verde', 'amarillo', 'verde'], 'SMN: solo su alerta (ni el Monitoreo ni la lluvia)');
  assert.ok(!S(`porQue(${RE},colorDe(${RE}))`).includes('Río Paraná'), 'con el SMN elegido, sin cuadrito del río');
  // "Municipios con alerta oficial" no depende del botón del mapa: con el SMN elegido, sigue siendo la lista del Monitoreo (13/11/2026)
  const semS = S('semOfi()');
  assert.strictEqual(semS, semN, 'la misma lista con el SMN elegido');
  assert.ok(!codigo.includes('semModo') && codigo.includes("if(ofi){$('sem').innerHTML=semOfi()") && html.includes('<h2 id="t-sem">Municipios con alerta oficial</h2>') && html.includes('<a href="#t-sem">Con alerta oficial</a>'), 'sección y menú');
  // En "Alertas oficiales del SMN", los municipios de cada día y horario se tocan: llevan al mapa con el botón "Servicio Meteorológico" (13/11/2026)
  const smnN = S("smnNombres(['Charata','Resistencia'],3)");
  assert.ok(smnN.includes('data-ms="' + CH + '">Charata<') && smnN.includes('data-ms="' + RE + '">Resistencia<') && smnN.includes('<span class="sSep" aria-hidden="true">, </span>') && smnN.endsWith('</span>.') && (smnN.match(/sSep/g) || []).length === 1, smnN);
  assert.ok(codigo.includes(`if(bm&&MODO!=='smn')bm.click();elegir(i,true);marcarSalto();verSec($('t-mapa'))`) && codigo.includes("smnNombres(g.mun,g.a.niv)"), 'tocar un municipio del SMN');
  S('pintarPortada()');
  assert.ok(S("$('portada').innerHTML").includes('Con alerta oficial') && S("$('portada').innerHTML").includes('4 de 70'), 'portada con el SMN elegido: la cuenta del Monitoreo');
  prep('smn', true, false);
  assert.deepStrictEqual(cols(), ['gris', 'gris', 'gris', 'gris'], 'SMN sin informe: gris');
  // Día con solo alertas por calor en el país (11/12/2026, decisión de Mariano): el SMN no listó otras (leidas 0); la de calor se pinta y el resto queda gris
  prep('smn', true);
  S(`SMN.leidas=0;SMN.alertas={${CH}:[['2026-11-13',101,3,3,3,3]],${RE}:[['2026-11-14',41,0,0,4,0]]}`);
  assert.deepStrictEqual(cols(), ['gris', 'gris', 'amarillo', 'gris'], 'solo calor: la alerta por calor se pinta y lo demás queda gris (una de tormenta con leidas 0 no cuenta)');
  assert.ok(S('smnSoloTemp()') === true && S('smnTempTxt()') === 'calor extremo');
  const eT = {}, nT = {}; elementos.mEstSmn = eT; elementos.modoNota = nT; S('pintarModo()');
  assert.strictEqual(eT.innerHTML, '<i aria-hidden="true" data-c="amarillo"></i>1 con alerta', 'el botón cuenta el municipio con alerta por calor');
  assert.ok(nT.innerHTML.startsWith('En este momento el SMN solo publica alertas por calor extremo: los demás municipios quedan en gris') && nT.innerHTML.includes('https://www.smn.gob.ar/alertas'), nT.innerHTML);
  assert.ok(codigo.includes("smnSoloTemp()?'<p>En este momento el SMN solo publica alertas por '+smnTempTxt()+', y este municipio no tiene."), 'tarjeta de un municipio en gris');
  // Sin alertas por calor: todo gris, con la frase de siempre
  S('SMN.alertas={}'); S('pintarModo()');
  assert.deepStrictEqual(cols(), ['gris', 'gris', 'gris', 'gris']);
  assert.ok(S('smnSoloTemp()') === false && nT.innerHTML.startsWith('El canal del SMN no trae alertas en este momento. Puede que no haya ninguna: <a href="https://www.smn.gob.ar/alertas"') && eT.innerHTML.endsWith('Sin informe'), nT.innerHTML + ' / ' + eT.innerHTML);
  delete elementos.mEstSmn; delete elementos.modoNota;
  // Sin el Monitoreo al día (o con más de 24 horas): el cálculo de antes (lluvia, SMN y el Paraná en la costa)
  prep('nino', false);
  assert.strictEqual(S('modoEf()'), 'calc');
  assert.deepStrictEqual(cols(), ['rojo', 'rojo', 'amarillo', 'verde'], 'cálculo de antes');
  S(`D.oficial={datos:{mun:${JSON.stringify(ofi)}},vivo:true,t:new Date(Date.now()-30*36e5)}`);
  assert.strictEqual(S('modoEf()'), 'nino', 'con más de 24 horas sigue el Monitoreo, con la fecha de la última lectura (13/11/2026)');
  assert.ok(S("pintarModo();$('modoNota').textContent").includes('Última lectura: '), 'dice la última lectura');
  // La elección se recuerda; de entrada, el Monitoreo; botones y textos de cada modo
  assert.ok(codigo.includes("const MODO_K='anc-modo-mapa';") && codigo.includes("localStorage.getItem(MODO_K)==='smn'?'smn':'nino'") && codigo.includes('localStorage.setItem(MODO_K,MODO)'));
  assert.ok(html.includes('<html lang="es" class="m-nino">') && /<button type="button" role="radio" data-modo="nino" aria-checked="true">.*?<span class="mNom">Centro de Monitoreo del Niño<\/span><span class="mEst" id="mEstNino"><\/span>/.test(html) && /data-modo="smn" aria-checked="false">.*?<span class="mNom">Servicio Meteorológico<\/span><span class="mEst" id="mEstSmn"><\/span>/.test(html));
  // Cada botón dice cuántos municipios tienen alerta con su criterio (13/11/2026: la única marca del otro criterio, sin otro cartel)
  prep('nino', true); const eN = {}, eS = {}; elementos.mEstNino = eN; elementos.mEstSmn = eS; S('pintarModo()'); delete elementos.mEstNino; delete elementos.mEstSmn;
  assert.ok(eN.innerHTML === '<i aria-hidden="true" data-c="rojo"></i>4 con alerta' && eS.innerHTML === '<i aria-hidden="true" data-c="amarillo"></i>1 con alerta', eN.innerHTML + ' / ' + eS.innerHTML);
  // Textos por modo: el borde punteado solo con el SMN o el cálculo de antes; la explicación de los colores, solo con el cálculo de antes (13/11/2026)
  assert.ok(html.includes('<span class="vSmn vCalc"><i class="punteado"></i>') && html.includes('<details class="det vCalc" id="d-colores">') && html.includes('<p class="regIntro sOfi">') && html.includes('<div class="sCalc">'), 'explicaciones de cada modo');
  assert.ok(html.includes('qué mapa elegiste (Monitoreo del Niño o Servicio Meteorológico)') && fs.readFileSync(path.join(raiz, 'privacidad.html'), 'utf8').includes('qué mapa elegiste'), 'privacidad');
  S(`MODO='nino';SMN=SMN_VACIO;D.oficial={datos:null};D.rio={datos:null};M.R=[];M.est={};M.todos=''`);
});

prueba('script: si falla el canal del SMN quedan las alertas anteriores y lo demás se renueva', () => {
  const pedir = url => url.indexOf('/series/937/') >= 0 ? { codigo: 200, texto: '[{"timestart":"2026-10-07T03:00:00.000Z","valor":20000}]' } : { codigo: 500, texto: '' };
  const antes = { capturado: 'antes', alertas: { 0: [] }, datos: { rio: { t: 'antes' } } };
  const r = gs.juntar(antes, '2026-10-07', new Date('2026-10-07T12:00:00Z'), () => { throw new Error('canal caído'); }, pedir);
  assert.ok(r.falla); assert.strictEqual(r.datos.capturado, 'antes');
  assert.strictEqual(r.datos.datos.yacy.t, '2026-10-07T12:00:00.000Z'); assert.strictEqual(r.datos.datos.rio.t, 'antes');
  const b = gs.juntar(antes, '2026-10-07', new Date('2026-10-07T12:00:00Z'), () => ({ capturado: 'ahora', leidas: 3 }), pedir);
  assert.strictEqual(b.falla, null); assert.strictEqual(b.datos.capturado, 'ahora'); assert.ok(b.datos.datos.yacy);
});

prueba('script: si el canal del SMN viene vacío para todo el país quedan las alertas anteriores hasta 3 horas', () => {
  const pedir = () => ({ codigo: 500, texto: '' }), ahora = new Date('2026-11-25T22:51:00Z');
  const antes = () => ({ capturado: '2026-11-25T21:51:00Z', leidas: 35, alertas: { 0: [[1]] }, datos: {} });
  const r = gs.juntar(antes(), '2026-11-25', ahora, () => ({ capturado: '2026-11-25T22:51:00Z', leidas: 0, alertas: { 0: [] } }), pedir);
  assert.strictEqual(r.falla, null); assert.strictEqual(r.vacio, true);
  assert.strictEqual(r.datos.capturado, '2026-11-25T21:51:00Z'); assert.strictEqual(r.datos.leidas, 35); assert.strictEqual(r.datos.vacio, ahora.toISOString());
  const viejo = antes(); viejo.capturado = '2026-11-25T19:00:00Z';   // más de 3 horas: se usa la lectura vacía (el mapa queda en gris)
  const v = gs.juntar(viejo, '2026-11-25', ahora, () => ({ capturado: 'ahora', leidas: 0 }), pedir);
  assert.strictEqual(v.vacio, false); assert.strictEqual(v.datos.leidas, 0);
  const b = gs.juntar(antes(), '2026-11-25', ahora, () => ({ capturado: 'ahora', leidas: 2 }), pedir);   // con alertas: la lectura nueva
  assert.strictEqual(b.vacio, false); assert.strictEqual(b.datos.capturado, 'ahora'); assert.ok(!('vacio' in b.datos));
  const c = gs.juntar({ capturado: '2026-11-25T22:00:00Z', leidas: 0, datos: {} }, '2026-11-25', ahora, () => ({ capturado: 'ahora', leidas: 0 }), pedir);
  assert.strictEqual(c.vacio, false);   // la anterior también vacía: no hay nada que guardar
});

prueba('script: una alerta que no cubre el centro del municipio igual lo alcanza por sus puntos interiores', () => {
  const { puntos, leerGeo, anillos, dentro } = require('../herramientas/puntos.js'), mun = leerGeo().mun;
  const P = JSON.parse(JSON.stringify(vm.runInContext('PUNTOS', gs)));
  assert.deepStrictEqual(P, puntos(mun));   // si cambia el mapa hay que volver a generar los puntos
  P.forEach((pts, i) => pts.forEach(q => assert.ok(anillos(mun[i][1]).some(a => dentro(q, a)), 'punto fuera de ' + mun[i][0])));
  // Un cuadro chico alrededor de un punto interior, lejos del centro
  const m = P.findIndex((pts, i) => pts.some(q => Math.abs(q[0] - gs.CENTROS[i][0]) > 0.15)), q = P[m].find(q => Math.abs(q[0] - gs.CENTROS[m][0]) > 0.15);
  const cuadro = [[q[0] - .02, q[1] - .02], [q[0] - .02, q[1] + .02], [q[0] + .02, q[1] + .02], [q[0] + .02, q[1] - .02]];
  assert.strictEqual(gs.dentro(gs.CENTROS[m], cuadro), false);
  assert.strictEqual(gs.tocaMunicipio(m, [cuadro]), true);
  assert.strictEqual(gs.tocaMunicipio(m, [[[-10, -10], [-10, -9], [-9, -9]]]), false);
});

prueba('script: la corrección de 3 horas del canal del SMN se decide sola', () => {
  const xml = (onset, expires) => '<alert><status>Actual</status><sent>2026-10-08T08:55:55-03:00</sent><info><event>Tormentas</event><severity>Severe</severity>' +
    `<onset>2026-10-08T${onset}-03:00</onset><expires>2026-10-08T${expires}-03:00</expires><area><polygon>-20,-70 -20,-50 -35,-50 -35,-70</polygon></area></info></alert>`;
  const armar = (xmls, previo) => JSON.parse(JSON.stringify(gs.armarConAjuste(xmls, '2026-10-08', new Date('2026-10-08T13:00:00Z'), previo)));
  // Como viene hoy el canal: 15 a 21 rotulado -03:00 son las 12 a 18 de Argentina. Se corrige: solo la tarde.
  const hoy = armar([xml('15:00:00', '20:59:59'), xml('15:00:00', '20:59:59'), xml('09:00:00', '14:59:59')]);
  assert.deepStrictEqual(hoy.ajuste, { alineadas: 3, corridas: 0, horas: 3 });
  assert.deepStrictEqual(hoy.alertas[0][0].slice(2, 6), [0, 4, 4, 0]);
  // Si el SMN arregla el canal, las mismas alertas llegan rotuladas 12 a 18 y 6 a 12: se dejan como vienen y el resultado es el mismo.
  const arreglado = armar([xml('12:00:00', '17:59:59'), xml('12:00:00', '17:59:59'), xml('06:00:00', '11:59:59')]);
  assert.deepStrictEqual(arreglado.ajuste, { alineadas: 0, corridas: 3, horas: 0 });
  assert.deepStrictEqual(arreglado.alertas, hoy.alertas);
  // Con pocos casos no se decide: sigue lo que se venía usando.
  assert.strictEqual(armar([xml('12:00:00', '17:59:59')]).ajuste.horas, 3);
  assert.strictEqual(armar([xml('12:00:00', '17:59:59')], 0).ajuste.horas, 0);
  assert.strictEqual(armar([], 0).ajuste.horas, 0);
  assert.strictEqual(armar([xml('13:20:00', '17:59:59')]).ajuste.alineadas, 0);   // comienzos fuera de hora justa no cuentan
  // Y vuelve a corregir si el canal vuelve a venir corrido.
  assert.strictEqual(armar([xml('15:00:00', '20:59:59'), xml('21:00:00', '23:59:59'), xml('09:00:00', '14:59:59')], 0).ajuste.horas, 3);
});

prueba('script: el canal general convertido en página y la alerta por calor sola (11/12/2026)', () => {
  // AR.php pasó a ser una página HTML ("Sin Avisos Meteorologicos"): no cuenta como canal; se usan los otros.
  const html = '<!DOCTYPE html><html><head><title>RSS CAP SMN</title></head><body><h1>Servicio Meteorologico Nacional - RSS CAP</h1><div class="titulo">Sin Avisos Meteorologicos</div></body></html>';
  const rss = (links) => '<?xml version="1.0"?><rss version="2.0"><channel><title>CAP</title>' + links.map(l => '<item><link>' + l + '</link></item>').join('') + '</channel></rss>';
  const a1 = 'https://ssl.smn.gob.ar/feeds/CAP/xml_generados/1_cap_es.xml', c1 = 'https://www3.smn.gob.ar/feeds/CAP/oladecalor/7_cap_es.xml';
  assert.deepStrictEqual(Array.from(gs.enlacesDelCanal(gs.juntarCanales([{ codigo: 200, texto: html }, { codigo: 200, texto: rss([a1]) }, { codigo: 200, texto: rss([]) }]))), [a1]);
  assert.throws(() => gs.juntarCanales([{ codigo: 200, texto: html }, { codigo: 404, texto: '' }]), /no devolvió un listado/);
  // Solo una alerta por calor en el país: no es lectura buena (leidas 0: correo a las 6 horas; el mapa del SMN pinta solo las de calor y deja el resto en gris, 11/12/2026; el aviso por calor sale igual); con una de tormenta, sí.
  const u = Array.from(gs.enlacesDelCanal(gs.juntarCanales([{ codigo: 200, texto: html }, { codigo: 200, texto: rss([]) }, { codigo: 200, texto: rss([c1]) }])));
  assert.deepStrictEqual(JSON.parse(JSON.stringify(gs.contarLeidas(u))), { leidas: 0, calor: 1 });
  assert.deepStrictEqual(JSON.parse(JSON.stringify(gs.contarLeidas([a1, 'https://ssl.smn.gob.ar/feeds/CAP/oladecalor/7_cap_es.xml']))), { leidas: 1, calor: 1 });
});

prueba('script: varios canales públicos del SMN (general, alertas 2026 y calor)', () => {
  const rss = (links) => '<?xml version="1.0"?><rss version="2.0"><channel><title>SMN</title><link>https://ssl.smn.gob.ar/feeds/CAP/oladecalor/rss_ola_calor_nuevo.xml</link>' +
    links.map(l => '<item><link>' + l + '</link></item>').join('') + '</channel></rss>';
  const a1 = 'https://ssl.smn.gob.ar/feeds/CAP/xml_generados/1_cap_es.xml', c1 = 'https://www3.smn.gob.ar/feeds/CAP/oladecalor/7_cap_es.xml';
  // Se juntan los tres; la misma alerta en dos canales se pide una vez; el enlace al propio canal (rss_…xml) no cuenta como alerta.
  const t = gs.juntarCanales([{ codigo: 200, texto: rss([a1, c1]) }, { codigo: 200, texto: rss([a1]) }, { codigo: 200, texto: rss([]) }]);
  assert.deepStrictEqual(Array.from(gs.enlacesDelCanal(t)), [a1, 'https://ssl.smn.gob.ar/feeds/CAP/oladecalor/7_cap_es.xml']);
  // Canales vacíos: ninguna alerta (el sitio sigue la regla del canal vacío).
  assert.strictEqual(gs.enlacesDelCanal(gs.juntarCanales([{ codigo: 200, texto: rss([]) }, { codigo: 200, texto: rss([]) }])).length, 0);
  // Si el general falla pero responde otro, se usa el otro.
  assert.deepStrictEqual(Array.from(gs.enlacesDelCanal(gs.juntarCanales([{ codigo: 503, texto: '' }, { codigo: 200, texto: rss([a1]) }]))), [a1]);
  // Si no responde ninguno, el error del general, como antes.
  assert.throws(() => gs.juntarCanales([{ codigo: 503, texto: '' }, { codigo: 404, texto: '' }]), /respondió 503/);
  assert.throws(() => gs.juntarCanales([{ codigo: 200, texto: '<html>mantenimiento</html>' }, { codigo: 500, texto: '' }]), /no devolvió un listado/);
  // Los canales que se leen: el general y los dos públicos nuevos; nunca los de muy corto plazo.
  assert.strictEqual(gs.FEED, 'https://ssl.smn.gob.ar/CAP/AR.php');
  assert.deepStrictEqual(Array.from(gs.FEEDS_EXTRA), ['https://ssl.smn.gob.ar/feeds/CAP/rss_alertaCAP_nuevo_2026.xml', 'https://ssl.smn.gob.ar/feeds/CAP/oladecalor/rss_ola_calor_nuevo.xml']);
  assert.ok(!gs.FEEDS_EXTRA.some(u => /cortoplazo|avisocorto/.test(u)));
});

prueba('script: alertas por calor del SMN (temperaturas extremas, carpeta oladecalor)', () => {
  // El canal general trae las de calor en otra carpeta y en www3: se toman, se piden por ssl y no se repiten. Las de muy corto plazo no.
  const canal = '<link>https://ssl.smn.gob.ar/feeds/CAP/xml_generados/1_cap_es.xml</link><link>https://www3.smn.gob.ar/feeds/CAP/oladecalor/87532_cap_es.xml</link>' +
    '<a href="https://ssl.smn.gob.ar/feeds/CAP/oladecalor/87532_cap_es.xml"></a><link>https://ssl.smn.gob.ar/feeds/CAP/avisocortoplazo/9_cap_es.xml</link><link>https://otro.sitio/feeds/CAP/oladecalor/x.xml</link>';
  assert.deepStrictEqual(Array.from(gs.enlacesDelCanal(canal)), ['https://ssl.smn.gob.ar/feeds/CAP/xml_generados/1_cap_es.xml', 'https://ssl.smn.gob.ar/feeds/CAP/oladecalor/87532_cap_es.xml']);
  // Como vino el 30/11/2026: sin onset (vale la hora de emisión), vence al día siguiente, zona chica alrededor de una ciudad.
  const calor = (sent, expires, sev) => '<cap:alert xmlns:cap="urn:oasis:names:tc:emergency:cap:1.2"><cap:sent>' + sent + '</cap:sent><cap:status>Actual</cap:status><cap:msgType>Alert</cap:msgType><cap:info>' +
    '<cap:event>TEMPERATURAS EXTREMAS CALOR - ALERTA AMARILLA</cap:event><cap:severity>' + (sev || 'Moderate') + '</cap:severity><cap:expires>' + expires + '</cap:expires><cap:description>---</cap:description>' +
    '<cap:area><cap:areaDesc>Resistencia y alrededores</cap:areaDesc><cap:polygon>-27,-59.5 -28,-59.5 -28,-58.5 -27,-58.5 -27,-59.5</cap:polygon></cap:area></cap:info></cap:alert>';
  const c = gs.leerCap(calor('2026-11-30T20:50:00-03:00', '2026-12-01T20:50:00-03:00'));
  assert.strictEqual(c.ev, 101); assert.strictEqual(c.nivel, 3);
  const j = JSON.parse(JSON.stringify(gs.armar([c], '2026-11-30', new Date('2026-11-30T22:00:00Z'))));
  const res = j.alertas[gs.MUNICIPIOS.indexOf('Resistencia')];
  // 20:50 rotulado -03:00 es 17:50 (la hora que muestra la página del SMN): hoy tarde y noche, mañana hasta la tarde.
  assert.deepStrictEqual(res, [['2026-11-30', 101, 0, 0, 3, 3, 0], ['2026-12-01', 101, 3, 3, 3, 0, 0]]);
  assert.deepStrictEqual(j.alertas[gs.MUNICIPIOS.indexOf('Taco Pozo')], [], 'solo los municipios dentro de la zona');
  // No cuentan para decidir la corrección de 3 horas, aunque se emitan en hora justa.
  const x = calor('2026-12-01T18:00:00-03:00', '2026-12-02T18:00:00-03:00');
  assert.deepStrictEqual(JSON.parse(JSON.stringify(gs.armarConAjuste([x, x, x], '2026-12-01', new Date('2026-12-01T22:00:00Z'), 3).ajuste)), { alineadas: 0, corridas: 0, horas: 3 });
});

prueba('script: enlaces del SMN con otro servidor (22/12/2026: las de calor venían de forms.smn.gob.ar)', () => {
  // Así venía el canal general el 22/12 a las 7:05, con 22 alertas por calor que el script no tomaba.
  const e = h => Array.from(gs.enlacesDelCanal('<item><link>http://' + h + '/feeds/CAP/oladecalor/87155_cap_es.xml</link></item>')), bien = ['https://ssl.smn.gob.ar/feeds/CAP/oladecalor/87155_cap_es.xml'];
  for (const h of ['forms.smn.gob.ar', 'www3.smn.gob.ar', 'ssl.smn.gob.ar', 'smn.gob.ar']) assert.deepStrictEqual(e(h), bien, h);
  for (const h of ['otro.sitio', 'smn.gob.ar.otro.sitio', 'otrosmn.gob.ar']) assert.deepStrictEqual(e(h), [], h);
  // Lo que no se reconoce se cuenta: una carpeta nueva no puede pasar sin dejar rastro. El propio canal y los de muy corto plazo no cuentan.
  const L = u => '<item><link>' + u + '</link><guid>' + u + '</guid></item>', B = 'https://ssl.smn.gob.ar/feeds/CAP/';
  const rss = x => '<?xml version="1.0"?><rss version="2.0"><channel><title>CAP</title><link>' + B + 'oladecalor/rss_ola_calor_nuevo.xml</link>' + x + '</channel></rss>';
  assert.strictEqual(gs.enlacesRaros(rss(L(B + 'xml_generados/1.xml') + L('http://forms.smn.gob.ar/feeds/CAP/oladecalor/7_cap_es.xml') + L(B + 'avisocortoplazo/9_cap_es.xml'))), 0);
  assert.strictEqual(gs.enlacesRaros(rss(L(B + 'oladefrio/7_cap_es.xml') + L(B + 'oladefrio/8_cap_es.xml'))), 2);
  // Estado de cada canal: cuántas alertas lista o por qué no sirvió.
  const c = rs => JSON.parse(JSON.stringify(gs.estadoCanales(rs))), ok = x => ({ codigo: 200, texto: rss(x) });
  assert.deepStrictEqual(c([ok(L(B + 'xml_generados/1.xml')), ok(L(B + 'xml_generados/1.xml')), ok('')]), { general: 1, alertas: 1, calor: 0 });
  assert.deepStrictEqual(c([{ codigo: 200, texto: '<html>CAP</html>' }, { codigo: 503, texto: '' }, ok(L(B + 'oladefrio/7.xml'))]), { general: 'no es un listado', alertas: 'error 503', calor: 0, raros: 1 });
  assert.strictEqual(gs.textoCanales({ general: 281, alertas: 281, calor: 21 }), 'general 281, alertas 281, calor 21');
  // Incompleta: algún archivo sin leer, o sin el canal de alertas o el de calor. El general puede faltar.
  assert.strictEqual(gs.lecturaIncompleta({ general: 'no es un listado', alertas: 0, calor: 0 }, 0), false);
  assert.strictEqual(gs.lecturaIncompleta({ general: 5, alertas: 5, calor: 'error 503' }, 0), true);
  assert.strictEqual(gs.lecturaIncompleta({ general: 5, alertas: 5, calor: 1 }, 1), true);
});

prueba('script: lo que falla en una lectura del SMN se vuelve a pedir una sola vez (22/12/2026)', () => {
  const B = 'https://ssl.smn.gob.ar/feeds/CAP/', J = x => JSON.parse(JSON.stringify(x)), R = gs.MUNICIPIOS.indexOf('Resistencia'), ahora = new Date('2026-12-22T23:51:00Z');
  const cap = '<cap:alert><cap:sent>2026-12-22T21:13:00-03:00</cap:sent><cap:status>Actual</cap:status><cap:event>TEMPERATURAS EXTREMAS CALOR - ALERTA AMARILLA</cap:event><cap:severity>Moderate</cap:severity>' +
    '<cap:expires>2026-12-23T21:13:00-03:00</cap:expires><cap:polygon>-27,-59.5 -28,-59.5 -28,-58.5 -27,-58.5 -27,-59.5</cap:polygon></cap:alert>', otra = cap.replace(/-27,/g, '-37,').replace(/-28,/g, '-38,').replace(/CALOR[^<]*/, '').replace('TEMPERATURAS EXTREMAS ', 'Tormentas');
  const rss = l => '<rss version="2.0"><channel><title>CAP</title>' + l.map(u => '<item><link>' + u + '</link></item>').join('') + '</channel></rss>';
  const tor = Array.from({ length: 50 }, (x, i) => B + 'xml_generados/' + i + '.xml'), cal = B + 'oladecalor/87155_cap_es.xml', w = console.warn;
  // resp(url, vez) → { codigo, texto }; devuelve la lectura, cuántas veces se pidió cada dirección y las pausas.
  const leer = resp => {
    const veces = {}; let pausas = 0; console.warn = () => {};
    const pedir = urls => urls.map(u => { veces[u] = (veces[u] || 0) + 1; return resp(u, veces[u]) || { codigo: 200, texto: /rss_ola/.test(u) ? rss([cal]) : /rss_alerta|AR\.php/.test(u) ? rss(tor) : u === cal ? cap : otra }; });
    try { return { d: J(gs.leerSmn('2026-12-22', ahora, pedir, () => { pausas++; })), veces, pausas }; } catch (e) { return { e, veces, pausas }; } finally { console.warn = w; }
  };
  const fila = [['2026-12-22', 101, 0, 0, 0, 3, 0], ['2026-12-23', 101, 3, 3, 3, 3, 0]];
  let r = leer(() => null);
  assert.deepStrictEqual([r.d.alertas[R], r.d.fallas, r.d.incompleta, r.pausas, r.d.canales], [fila, 0, false, 0, { general: 50, alertas: 50, calor: 1 }], 'sin fallas no se pide nada de más');
  assert.ok(Object.values(r.veces).every(n => n === 1));
  r = leer((u, n) => n === 1 && (u === cal || u === tor[3]) ? { codigo: 503, texto: '' } : null);
  assert.deepStrictEqual([r.d.alertas[R], r.d.fallas, r.d.incompleta, r.pausas], [fila, 0, false, 1], 'el reintento la recupera');
  assert.deepStrictEqual(Object.keys(r.veces).filter(u => r.veces[u] > 1).sort(), [cal, tor[3]].sort(), 'solo se repiten los que fallaron');
  r = leer(u => u === cal ? { codigo: 200, texto: cap.slice(0, 200) } : null);
  assert.deepStrictEqual([r.d.alertas[R], r.d.fallas, r.d.incompleta, r.veces[cal]], [[], 1, true, 2], 'un archivo cortado cuenta como falla, y no se insiste más de una vez');
  // Más de la cuarta parte: la lectura no se usa y no se repite el pedido (no saturar al SMN).
  r = leer(u => /xml_generados/.test(u) && +/(\d+)\.xml/.exec(u)[1] < 20 ? { codigo: 503, texto: '' } : null);
  assert.ok(/No se pudieron leer 20 de 51/.test(r.e.message) && r.pausas === 0); assert.deepStrictEqual(J(r.e.canales), { general: 50, alertas: 50, calor: 1 });
  // El canal de calor no responde: se pide otra vez solo ese; si sigue sin responder, la lectura queda incompleta.
  r = leer((u, n) => /rss_ola/.test(u) && n === 1 ? { codigo: 500, texto: '' } : null);
  assert.deepStrictEqual([r.d.alertas[R], r.d.incompleta, r.veces[gs.FEED], r.veces[gs.FEEDS_EXTRA[1]]], [fila, false, 1, 2]);
  r = leer(u => /rss_ola/.test(u) ? { codigo: 500, texto: '' } : null);
  assert.deepStrictEqual([r.d.alertas[R], r.d.incompleta, r.d.fallas, r.d.canales.calor], [[], true, 0, 'error 500']);
});

prueba('script: una lectura con fallas no borra las alertas vigentes, hasta 3 horas (22/12/2026)', () => {
  const J = x => JSON.parse(JSON.stringify(x)), pedir = () => ({ codigo: 500, texto: '' }), fechas = ['2026-12-22', '2026-12-23', '2026-12-24', '2026-12-25'], canales = { general: 300, alertas: 300, calor: 21 };
  const calor = [['2026-12-22', 101, 0, 0, 0, 3, 0], ['2026-12-23', 101, 3, 3, 3, 3, 0]], hora = h => new Date('2026-12-22T' + h + ':51:00Z');
  const lect = (t, al, mas) => () => Object.assign({ capturado: t.toISOString(), fechas, leidas: 579, calor: 21, fallas: 0, canales, incompleta: false, alertas: J(al) }, mas), mala = { fallas: 42, incompleta: true };
  // Como fue: 19:51 bien, 20:51 con 42 fallas y sin la de calor, 21:51 bien. La copia de las 19:51 es de antes del cambio (sin "completa").
  const previa = { capturado: hora(22).toISOString(), fallas: 0, leidas: 281, alertas: { 0: calor.concat([['2026-12-22', 41, 0, 3, 3, 0, 1]]), 1: [] }, datos: {} };
  const a = gs.juntar(J(previa), '2026-12-22', hora(23), lect(hora(23), { 0: [], 1: [] }, mala), pedir);
  assert.deepStrictEqual(J(a.datos.alertas), { 0: calor, 1: [] }, 'sigue la de calor; la de tormentas de la mañana y la tarde ya terminó');
  assert.deepStrictEqual([a.datos.conserva, a.datos.completa, a.datos.capturado, 'incompleta' in a.datos], [1, hora(22).toISOString(), hora(23).toISOString(), false]);
  assert.deepStrictEqual(J(a.frescas), { 0: [], 1: [] }, 'al celular solo se avisa lo recién leído');
  const b = gs.juntar(J(a.datos), '2026-12-22', new Date('2026-12-23T00:51:00Z'), lect(new Date('2026-12-23T00:51:00Z'), { 0: calor, 1: [] }), pedir);
  assert.deepStrictEqual(J(b.datos.alertas), { 0: calor, 1: [] }); assert.ok(!('conserva' in b.datos) && b.datos.completa === b.datos.capturado, 'la lectura completa manda');
  // Una lectura completa sin la alerta la saca enseguida.
  assert.deepStrictEqual(J(gs.juntar(J(previa), '2026-12-22', hora(23), lect(hora(23), { 0: [], 1: [] }), pedir).datos.alertas), { 0: [], 1: [] });
  // Se cuentan 3 horas desde la última completa, aunque en el medio haya otras con fallas.
  let d = J(previa); const quedan = [];
  for (const t of ['2026-12-22T23:51:00Z', '2026-12-23T00:51:00Z', '2026-12-23T01:51:00Z', '2026-12-23T02:51:00Z']) { d = J(gs.juntar(d, '2026-12-22', new Date(t), lect(new Date(t), { 0: [], 1: [] }, mala), pedir).datos); quedan.push(d.alertas[0].length); }
  assert.deepStrictEqual(quedan, [2, 2, 0, 0]);
  // Franja por franja queda el nivel más alto; lo nuevo no se pierde y los días que pasaron no vuelven.
  const u = J(gs.sumarVigentes({ 0: [['2026-12-23', 101, 3, 3, 3, 0, 0]], 1: [['2026-12-24', 41, 0, 3, 0, 0, 1]] }, { 0: [['2026-12-21', 101, 5, 5, 5, 5, 0], ['2026-12-23', 101, 0, 4, 4, 0, 0]], 1: [] }, fechas, hora(23)));
  assert.deepStrictEqual(u, { alertas: { 0: [['2026-12-23', 101, 3, 4, 4, 0, 0]], 1: [['2026-12-24', 41, 0, 3, 0, 0, 1]] }, municipios: 1 });
  // Si el canal viene vacío o falla la lectura, queda anotado qué trajo cada canal en esa lectura.
  const v = gs.juntar(J(previa), '2026-12-22', hora(23), lect(hora(23), { 0: [], 1: [] }, { leidas: 0, canales: { general: 0, alertas: 0, calor: 'error 503' }, incompleta: true }), pedir);
  assert.deepStrictEqual([v.vacio, v.datos.canales.calor, v.datos.alertas[0].length], [true, 'error 503', 3]);
  const f = gs.juntar(J(previa), '2026-12-22', hora(23), () => { throw Object.assign(new Error('x'), { canales: { general: 'error 500' } }); }, pedir);
  assert.deepStrictEqual([!!f.falla, J(f.datos.canales), f.frescas], [true, { general: 'error 500' }, null]);
  // El sitio acepta la copia con los datos nuevos.
  const s = Object.assign(J(a.datos), { emitido: a.datos.capturado, areas: Array.from({ length: 70 }, (x, i) => i) });
  assert.strictEqual(S('smnVale(' + JSON.stringify(s) + ')'), true);
});

prueba('sitio y script: lo que está escrito dos veces coincide', () => {
  // Lectura del río
  const crudo = [{ timestart: '2026-10-06T03:00:00.000Z', valor: 4.5 }, { timestart: '2026-10-05T15:00:00.000Z', valor: 4.4 },
    { timestart: '2026-10-06T15:00:00.000Z', valor: 4.6, timeupdate: '2026-10-06T16:00:00.000Z' }, { timestart: '2026-10-07T01:00:00.000Z', valor: 4.7 }, { timestart: '2026-10-07T12:00:00.000Z', valor: 99 }];
  const rs = JSON.parse(JSON.stringify(gs.normRio(crudo)));
  assert.deepStrictEqual(rs.obs, [['2026-10-05', 4.4], ['2026-10-06', 4.7]]);   // en hora argentina, la última lectura de cada día; 99 es imposible
  assert.ok(S(`FORMA.rio(${JSON.stringify(rs)})`), 'el sitio acepta lo que arma el script');
  // Lluvia: un día suelto sin dato cuenta como 0; si faltan más de 3, no se usa (no se puede decir que no llovió)
  const ll = v => [{ daily: { time: ['2026-10-07', '2026-10-08', '2026-10-09', '2026-10-10', '2026-10-11'], precipitation_sum: v } }];
  assert.deepStrictEqual(JSON.parse(JSON.stringify(gs.normLluvia(ll([1, null, 2, 0, 0]), 1).mm)), [[1, 0, 2, 0, 0]]);
  assert.throws(() => gs.normLluvia(ll([null, null, null, null, 1]), 1));
  // Lectura de lo que suelta Yacyretá
  const yc = [{ timestart: '2026-10-12T03:00:00.000Z', valor: 27200 }, { timestart: '2026-10-11T03:00:00.000Z', valor: 23800.4 },
    { timestart: '2026-10-13T03:00:00.000Z', valor: 32800, timeupdate: 'x' }, { timestart: '2026-10-10T03:00:00.000Z', valor: -1 }, { timestart: '2026-10-09T03:00:00.000Z', valor: null }];
  const ys = JSON.parse(JSON.stringify(gs.normYacy(yc)));
  assert.deepStrictEqual(ys.obs, [['2026-10-11', 23800], ['2026-10-12', 27200], ['2026-10-13', 32800]]);
  assert.ok(S(`FORMA.yacy(${JSON.stringify(ys)})`)); assert.throws(() => gs.normYacy([{ timestart: '2026-10-10T03:00:00.000Z', valor: 0 }]));
  // Números de fenómeno
  ['Tormentas', 'Lluvias', 'Nevadas', 'Viento', 'Viento Zonda', 'Temperaturas extremas calor', 'Temperaturas extremas frío', 'Niebla', 'Humo', 'Polvo']
    .forEach(n => assert.ok(S(`SMN_EV[${gs.idEvento(n)}]`), n));
  // "¿Cómo se decide el color?" (tarjetitas desde el 12/11/2026): los milímetros del texto son los umbrales del cálculo; la lluvia solo da rojo
  const rojo = html.slice(html.indexOf('<li data-c="rojo"><b>Rojo</b>'), html.indexOf('<li data-c="naranja"><b>Naranja</b>'));
  const n = (cayo, viene, max) => S(`nivelLluvia({cayo:${cayo},viene:${viene},max:${max}})`);
  const lr = /(\d+) mm en 3 días, (\d+) mm en un día, o (\d+) mm si ya cayeron (\d+) mm/.exec(rojo).slice(1).map(Number);
  const r7 = lr[0], r1 = lr[1], rc = [lr[3], lr[2]];
  assert.strictEqual(n(0, r7, 0), 2); assert.strictEqual(n(0, r7 - 1, 0), 0);
  assert.strictEqual(n(0, 0, r1), 2); assert.strictEqual(n(0, 0, r1 - 1), 0);
  assert.strictEqual(n(...rc, 0), 2); assert.strictEqual(n(rc[0] - 1, rc[1], 0), 0);
  const fuera = html.slice(html.indexOf('<li data-c="naranja"><b>Naranja</b>'), html.indexOf('<ul class="regNotas">'));
  assert.ok(fuera && !fuera.includes('Lluvia</span>'), 'la lluvia no aparece en naranja, amarillo ni verde');
});

prueba('lluvia medida: el script suma lo caído por estación, descarta lo viejo o imposible y controla con las vecinas', () => {
  const ahora = new Date('2026-10-13T12:00:00Z'), h = n => new Date(ahora.getTime() - n * 36e5).toISOString();
  const o = (serie, hrs, valor) => ({ series_id: serie, timestart: h(hrs), timeend: h(hrs), valor });
  // Una lectura por hora durante 4 días, con lluvia en algunas horas: { horas atrás: mm }
  const horaria = (serie, lluvia, desde = 1, hasta = 96) => Array.from({ length: hasta - desde + 1 }, (_, i) => o(serie, desde + i, (lluvia || {})[desde + i] || 0));
  const crudo = [
    ...horaria(39058, { 3: 2, 10: 1.5, 26: 4, 70: 5, 80: 9 }), o(39058, 3, 2),   // Charadai, con una lectura repetida
    ...horaria(39083, { 5: 12 }),                                                 // Los Gansos
    ...horaria(39082),                                                            // La Horqueta: siempre 0, con dos vecinas que midieron más de 10 mm
    ...horaria(39140, { 2: 30 }),                                                 // Cote Lai: 30 mm, mucho más que sus vecinas
    ...horaria(33262, { 4: 1 }),                                                  // Laguna Blanca
    ...horaria(39077),                                                            // El 38 Norte: 0, vecina de Charadai y Cote Lai
    o(43703, 1, 0), ...horaria(43703, {}, 48, 96), o(43703, 2, -1), o(43703, 3, 999), o(43703, 4, 151), o(43703, 5, null),   // Castelli: faltan lecturas, valores imposibles
    o(33892, 30, 7),                                                              // Las Lomitas: última lectura de hace 30 horas
    o(99999, 1, 5)                                                                // serie que no está en la lista
  ];
  const m = JSON.parse(JSON.stringify(gs.normMedida(crudo, ahora))), por = Object.fromEntries(m.e.map(x => [x[0], x]));
  assert.deepStrictEqual(m.e.map(x => x[0]), ['Castelli', 'Laguna Blanca', 'Cote Lai', 'Charadai', 'Los Gansos']);   // de norte a sur
  assert.deepStrictEqual(m.dudosas.map(x => x[0]).sort(), ['El 38 Norte', 'La Horqueta']);
  const ch = por.Charadai;
  assert.strictEqual(ch[3], h(1)); assert.strictEqual(ch[4], 3.5); assert.strictEqual(ch[5], 12.5); assert.strictEqual(ch[6], 0);   // 24 h y 3 días antes de la última lectura
  assert.strictEqual(por['Cote Lai'][6], 2);                 // mucho más que las vecinas (Charadai y Laguna Blanca; El 38 Norte ya no cuenta)
  assert.strictEqual(por['Los Gansos'][6], 0);               // 12 mm: no llega a 20
  assert.deepStrictEqual(por.Castelli.slice(4), [0, 0, 1]);  // faltan lecturas; los valores imposibles no suman
  assert.throws(() => gs.normMedida([o(33892, 30, 7)], ahora));
  assert.throws(() => gs.normMedida({ rows: [] }, ahora));
  // Sin dos vecinas con lluvia no se descarta a nadie por marcar 0
  assert.deepStrictEqual(JSON.parse(JSON.stringify(gs.normMedida(horaria(39082), ahora))).e[0].slice(4), [0, 0, 0]);
  // Un solo pedido con todas las estaciones, desde 4 días antes
  const u = gs.urlMedida(ahora);
  assert.ok(u.startsWith('https://alerta.ina.gob.ar/a5/obs/puntual/observaciones?tipo=puntual&series_id='));
  assert.strictEqual(u.split('series_id=')[1].split('&')[0].split(',').length, gs.MEDIDA.length);
  assert.ok(u.includes('timestart=2026-10-09T11:00:00Z&timeend=2026-10-13T13:00:00Z'));
  assert.strictEqual(new Set(gs.MEDIDA.map(x => x[0])).size, gs.MEDIDA.length);
  gs.MEDIDA.forEach(x => assert.ok(x[2] > -28.2 && x[2] < -24 && x[3] > -63.7 && x[3] < -58.2 && x[1].length > 2, x[1]));
  // La copia pasa la revisión de forma del sitio
  assert.ok(S(`FORMA.medida(${JSON.stringify(Object.assign({ t: ahora.toISOString() }, m))})`));
  assert.strictEqual(S(`FORMA.medida({t:'${ahora.toISOString()}',e:[['X',-27,-59,'nada',1,2,0]]})`), false);
  assert.strictEqual(S(`FORMA.medida({t:'${ahora.toISOString()}',e:[['X',-27,-59,'${h(1)}',-1,2,0]]})`), false);
  assert.strictEqual(S(`FORMA.medida({t:'${ahora.toISOString()}',e:[['X',-27,-59,'${h(1)}',1,2,7]]})`), false);
  assert.strictEqual(S(`FORMA.medida({t:'${ahora.toISOString()}',e:[]})`), false);
});

prueba('lluvia medida: el detalle del municipio usa la estación más cercana, reciente y a menos de 50 km', () => {
  const h = n => new Date(Date.now() - n * 36e5).toISOString();
  const i = S(`GEO.mun.findIndex(m=>m[0]==='Charadai')`), [lat, lon] = S(`[GEO.mun[${i}][2],GEO.mun[${i}][3]]`);
  const pon = e => S(`LISTO=true;D.medida={datos:${JSON.stringify({ t: h(0), e })},vivo:true,t:new Date()};medidaInfo(${i})`);
  const cerca = ['Cerca', lat + 0.05, lon, h(2), 2.4, 30, 0], lejos = ['Lejos', lat + 0.3, lon, h(2), 1, 1, 0], vieja = ['Vieja', lat, lon, h(30), 50, 50, 0];
  let t = pon([lejos, cerca, vieja]);
  assert.ok(t.includes('estación Cerca, a 6 km: '), t); assert.ok(t.includes('2,4 mm en 24 horas y 30 mm en 3 días'), t);
  assert.ok(t.includes('no cambia el color'));
  assert.ok(!t.includes('Ojo') && !t.includes('Faltan lecturas'));
  t = pon([['Con avisos', lat, lon, h(1), 25, 25, 3]]);
  assert.ok(t.includes('<b>Ojo:</b> las estaciones vecinas midieron mucho menos') && t.includes('Faltan lecturas de esta estación'), t);
  t = pon([vieja, ['Muy lejos', lat + 1, lon, h(1), 5, 5, 0]]);
  assert.ok(t.includes('no hay una estación con datos de las últimas 24 horas a menos de 50 km'), t);
  // En una localidad del semáforo se mide desde la ciudad, no desde el centro del municipio
  const r = S(`MUNI[0]`), lr = S(`[LOCS[0].lat,LOCS[0].lon]`);
  t = S(`D.medida={datos:${JSON.stringify({ t: h(0), e: [['Junto a la ciudad', lr[0] + 0.1, lr[1], h(1), 4, 9, 0]] })},vivo:true,t:new Date()};medidaInfo(${r})`);
  assert.ok(t.includes('estación Junto a la ciudad, a 11 km de Resistencia: 4 mm'), t);
  assert.strictEqual(S(`D.medida={datos:null,error:true};medidaInfo(${i})`).includes('no se pudo consultar'), true);
  assert.strictEqual(S(`delete D.medida;medidaInfo(${i})`), '');
});

prueba('pronóstico del Paraguay: el script lo arma por puerto, el sitio lo acepta y se muestra sin cambiar colores', () => {
  const f = (dia, valor, qualifier) => ({ timestart: dia + 'T03:00:00.000Z', timeend: dia + 'T03:00:00.000Z', valor, qualifier });
  const serie = (id, base) => ({ series_id: id, pronosticos: [f('2026-10-13', base, 'main'), f('2026-10-13', base - 0.1, 'inferior'), f('2026-10-13', base + 0.1, 'superior'),
    f('2026-10-20', base + 1.6, 'main'), f('2026-10-20', base + 1, 'inferior'), f('2026-10-20', base + 2.2, 'superior')] });
  const crudo = { id: 1, forecast_date: '2026-10-12T12:00:00.000Z', cal_id: 312, series: [serie(1525, 2.4), serie(3127, 3.3), serie(1, 9)] };
  const g = JSON.parse(JSON.stringify(gs.normPronoPy(crudo)));
  assert.deepStrictEqual(Object.keys(g).sort(), ['emitido', 'formosa', 'pilcomayo']);
  assert.deepStrictEqual(g.formosa[1].map(v => typeof v === 'number' ? Math.round(v * 100) / 100 : v), ['2026-10-20', 4.3, 4.9, 5.5]);
  assert.ok(S(`FORMA.pronoPy(${JSON.stringify(g)})`));
  assert.strictEqual(S(`FORMA.pronoPy({emitido:'2026-10-12T12:00:00.000Z'})`), false);
  assert.throws(() => gs.normPronoPy({ forecast_date: '2026-10-12T12:00:00.000Z', series: [serie(1, 3)] }));
  const ver = (dia, d) => S(`hoy='${dia}';D.pronoPy={datos:${JSON.stringify(d)},vivo:true,t:new Date()};pronoPyInfo()`);
  let t = ver('2026-10-13', g);
  assert.ok(t.includes('<b>Puerto Formosa:</b> 3,30 m previsto para el 13/10; llegaría a 4,90 m el 20/10 (entre 4,30 y 5,50 m)'), t);
  assert.ok(!t.includes('class="aviso"') && !t.includes('Atención'));
  // Cerca de la alerta de Puerto Pilcomayo (5,35 m) y por encima
  const alto = JSON.parse(JSON.stringify(g)); alto.pilcomayo[1][3] = 5.0;
  assert.ok(ver('2026-10-13', alto).includes('<b>Atención:</b> en Puerto Pilcomayo'));
  alto.pilcomayo[1][3] = 5.4;
  assert.ok(ver('2026-10-13', alto).includes('El pronóstico para Puerto Pilcomayo puede llegar al nivel de alerta'));
  assert.ok(ver('2026-10-21', Object.assign({}, g, { emitido: '2026-10-18T12:00:00.000Z' })).includes('no trae fechas próximas'));
  assert.ok(ver('2026-10-25', g).includes('tiene más de 7 días'));
  S(`delete D.pronoPy;hoy=diaAR(new Date())`);
});

prueba('pronóstico del Paraná: con 3 días o más avisa que no incluye lo que pasó río arriba después', () => {
  const f = (em, h) => S(`hoy='${h}';pronoAtraso({emitido:'${em}'})`);
  assert.strictEqual(f('2026-10-09', '2026-10-11'), '');
  assert.strictEqual(f('2026-10-09', '2026-10-12'), ' Es del 9/10: no incluye lo que pasó río arriba después.');
  assert.strictEqual(f('2026-10-09', '2026-10-13'), ' Es del 9/10: no incluye lo que pasó río arriba después.');
  S(`hoy=diaAR(new Date())`);
});

prueba('aviso: lluvia sin renovar por más de 24 horas, por correo', () => {
  const ahora = new Date('2026-10-08T12:00:00Z'), hace = h => new Date(ahora - h * 36e5).toISOString();
  assert.strictEqual(gs.decidirAviso(hace(2), ahora, false), '');
  assert.strictEqual(gs.decidirAviso(hace(25), ahora, false), 'avisar');
  assert.strictEqual(gs.decidirAviso(hace(30), ahora, true), '');          // ya se avisó: no se repite
  assert.strictEqual(gs.decidirAviso(hace(1), ahora, true), 'limpiar');    // volvió la lluvia
  assert.strictEqual(gs.decidirAviso('basura', ahora, false), '');
});

prueba('aviso: SMN sin una lectura buena por más de 6 horas, por correo a Mariano (3/12)', () => {
  const ahora = new Date('2026-12-03T12:00:00Z'), hace = h => new Date(ahora - h * 36e5).toISOString(), J = x => JSON.parse(JSON.stringify(x));
  assert.strictEqual(vm.runInContext('SMN_AVISO_H', gs), 6);
  assert.deepStrictEqual(J(gs.decidirSmn(true, hace(1), ahora, false)), { que: '', ultima: ahora.toISOString() }, 'lectura buena: guarda la hora');
  assert.deepStrictEqual(J(gs.decidirSmn(false, hace(5), ahora, false)), { que: '', ultima: hace(5) }, '5 horas: todavía no');
  assert.strictEqual(gs.decidirSmn(false, hace(7), ahora, false).que, 'avisar');
  assert.strictEqual(gs.decidirSmn(false, hace(9), ahora, true).que, '', 'ya avisado: no se repite');
  assert.strictEqual(gs.decidirSmn(true, hace(9), ahora, true).que, 'volvio', 'cuando vuelve, avisa una vez');
  assert.strictEqual(gs.decidirSmn(true, hace(1), ahora, false).que, '', 'si nunca se avisó, volver no manda nada');
  assert.deepStrictEqual(J(gs.decidirSmn(false, '', ahora, false)), { que: '', ultima: '' }, 'sin ninguna lectura buena guardada no avisa');
  const gsTxt = fs.readFileSync(path.join(raiz, 'apps-script', 'alertas-smn-apps-script.gs'), 'utf8');
  assert.ok(gsTxt.includes("var buena = !r.falla && !r.vacio && r.datos && r.datos.leidas > 0;"), 'canal con error o vacío no es lectura buena');
  assert.ok(/avisarPuentes\(ahora\)[^\n]*\n\s*try \{ console\.log\('Correo del SMN: ' \+ avisarSmn\(r, ahora\)\)/.test(gsTxt), 'se mira en cada lectura y nunca frena la renovación');
});

prueba('prueba del canal vacío (15/12): falla del SMN, sin alertas o no se sabe', () => {
  const ahora = new Date('2026-12-15T16:00:00Z'), hace = h => new Date(ahora - h * 36e5).toISOString(), J = x => JSON.parse(JSON.stringify(x));
  const d = (o, t) => { const r = gs.decidirVacio(Object.assign({ vaciado: hace(5), vence: hace(6), acp: '', acpOk: true }, o), t || ahora); return r.v + ' ' + r.m; };
  assert.strictEqual(d({}), 'sin vencidas');
  assert.strictEqual(d({ acp: hace(15) }), 'sin vencidas', 'un aviso viejo, de antes del vaciado, no cuenta');
  assert.strictEqual(d({ acp: hace(1) }), 'falla acp', 'avisos de tormenta con el canal vacío');
  assert.strictEqual(d({ acp: hace(1), vence: '' }), 'falla acp', 'no hace falta el vencimiento');
  assert.strictEqual(d({ vence: hace(-8) }), 'falla antes', 'desaparecieron antes de vencer');
  assert.strictEqual(d({ acp: hace(5.5) }), 'duda acp-previo');
  assert.strictEqual(d({ vaciado: hace(12), vence: hace(13), acp: hace(8) }), 'duda acp-posterior');
  assert.strictEqual(d({ acpOk: false }), 'duda acp-sin-leer');
  assert.strictEqual(d({ vence: '' }), 'duda sin-vencimiento', 'recién instalado');
  assert.strictEqual(d({ vaciado: hace(25), vence: hace(26) }), 'duda tiempo');
  // Canal de corto plazo: la hora sale del nombre del archivo (UTC); el renglón de relleno no es un aviso.
  const rss = x => '<?xml version="1.0"?><rss version="2.0"><channel>' + x + '</channel></rss>', L = n => '<item><link>https://ssl.smn.gob.ar/feeds/CAP/avisocortoplazo/' + n + '_cap_es.xml</link></item>';
  assert.strictEqual(gs.ultimoAcp(rss(L('2026_12_15_0013') + L('2026_12_15_0117') + L('2026_12_14_2308')), ahora), '2026-12-15T01:17:00.000Z');
  assert.strictEqual(gs.ultimoAcp(rss('<item><title>Aviso</title><description>No se han emitido Avisos Meteorologicos a corto plazo en la REPUBLICA ARGENTINA</description></item>'), ahora), '');
  assert.strictEqual(gs.ultimoAcp(rss(''), ahora), '');
  assert.throws(() => gs.ultimoAcp('<html>mantenimiento</html>', ahora), /no devolvió un listado/);
  assert.throws(() => gs.ultimoAcp(rss('<item><link>https://otra/cosa.xml</link></item>'), ahora), /formato desconocido/);
  // De una lectura a la otra: el canal de corto plazo se pide solo con el canal vacío; con alertas, vuelve a empezar.
  let pedidos = 0; const acp = v => () => { pedidos++; if (v === null) throw new Error('x'); return v; };
  let e = J(gs.seguirPrueba({}, { leidas: 40, vence: hace(6) }, new Date(hace(7)), acp('')));
  assert.deepStrictEqual([e, pedidos], [{ v: 'bien', m: '', vence: hace(6) }, 0]);
  e = J(gs.seguirPrueba(e, { leidas: 0, vence: '' }, new Date(hace(5)), acp('')));
  assert.deepStrictEqual([e.v, e.vaciado, e.vence, pedidos], ['sin', hace(5), hace(6), 1]);
  e = J(gs.seguirPrueba(e, null, new Date(hace(4)), acp('')));
  assert.deepStrictEqual([e.v, e.vaciado, pedidos], ['sin-respuesta', hace(5), 1]);
  e = J(gs.seguirPrueba(e, { leidas: 0 }, new Date(hace(3)), acp(null)));
  assert.strictEqual(e.m, 'acp-sin-leer');
  e = J(gs.seguirPrueba(e, { leidas: 0 }, ahora, acp(hace(1))));
  assert.deepStrictEqual([e.v, e.vaciado], ['falla', hace(5)]);
  assert.deepStrictEqual(J(gs.seguirPrueba(e, { leidas: 3, vence: hace(-9) }, ahora, acp(''))), { v: 'bien', m: '', vence: hace(-9) });
  // Vencimiento de la última alerta: sin las de calor. No se publica: juntar lo saca.
  assert.strictEqual(gs.venceUltima([{ ev: 37, hasta: new Date(hace(2)) }, null, { ev: 101, hasta: new Date(hace(-20)) }]), hace(2));
  const j = gs.juntar({}, '2026-12-15', ahora, () => ({ capturado: 'x', leidas: 2, vence: hace(1) }), () => { throw new Error('sin red'); });
  assert.deepStrictEqual([J(j.senal), 'vence' in j.datos], [{ leidas: 2, vence: hace(1) }, false]);
  // El correo de las 6 horas dice cuál de los casos parece ser.
  const a = (f, x) => gs.textoSmn(f, x).asunto;
  assert.strictEqual(a('respondió 503', { v: 'sin-respuesta' }), 'el SMN no se puede leer hace más de 6 horas');
  assert.strictEqual(a('', { v: 'falla', m: 'acp' }), 'el SMN parece estar fallando');
  assert.strictEqual(a('', { v: 'sin', m: 'vencidas' }), 'el SMN no tiene alertas, parece normal');
  assert.strictEqual(a('', { v: 'duda', m: 'tiempo' }), 'el SMN no trae alertas hace más de 6 horas');
  assert.ok(gs.textoSmn('', null).cuerpo.includes('No se sabe'), 'si la prueba falla, el correo sale igual');
});

prueba('correo de los avisos al celular: recién si falla también el reintento (15/12)', () => {
  const f = (...a) => { const r = gs.decidirFcm(...a); return [r.mandar, r.estado]; };
  assert.deepStrictEqual(f(2, 62, ''), [false, 'espera']);
  assert.deepStrictEqual(f(0, 2, 'espera'), [false, ''], 'el 13/12: el reintento salió bien, sin correo');
  assert.deepStrictEqual(f(2, 2, 'espera'), [true, '1']);
  assert.deepStrictEqual(f(2, 2, '1'), [false, '1'], 'uno solo por caída');
  assert.deepStrictEqual(f(0, 0, 'espera'), [false, ''], 'sin nada para reintentar, no queda en espera');
  assert.deepStrictEqual(f(0, 0, '1'), [false, '1']);
  assert.deepStrictEqual(f(0, 5, '1'), [false, '']);
});

prueba('puente del nivel por municipio (25/11): se usa solo si la lectura directa falló, con menos de 3 horas, y el correo sigue viendo la ruta caída', () => {
  const ahora = new Date('2026-11-25T17:00:00Z'), hace = h => new Date(ahora - h * 36e5).toISOString(), J = x => JSON.parse(JSON.stringify(x));
  const mun = { Resistencia: 1 }, viejo = { mun: { Resistencia: 2 }, t: hace(120) };
  let o = J(gs.conPuente({ oficial: viejo }, { oficial: 'Address unavailable' }, { mun, t: hace(1) }, ahora));
  assert.deepStrictEqual(o.oficial, { mun, t: hace(1), puente: true, tDirecto: hace(120) });
  // la corrida siguiente: lo anterior ya venía del puente; se mantiene la última lectura directa
  o = J(gs.conPuente({ oficial: o.oficial }, { oficial: 'x' }, { mun, t: hace(0.1) }, ahora));
  assert.deepStrictEqual([o.oficial.t, o.oficial.tDirecto], [hace(0.1), hace(120)]);
  // la lectura directa anduvo: el puente no se usa
  o = J(gs.conPuente({ oficial: { mun, t: hace(0) } }, {}, { mun: { Resistencia: 3 }, t: hace(0.5) }, ahora));
  assert.ok(!o.oficial.puente);
  // puente viejo (más de 3 horas), sin datos o con hora del futuro: queda lo anterior
  assert.deepStrictEqual(J(gs.conPuente({ oficial: viejo }, { oficial: 'x' }, { mun, t: hace(4) }, ahora)).oficial, viejo);
  assert.deepStrictEqual(J(gs.conPuente({ oficial: viejo }, { oficial: 'x' }, null, ahora)).oficial, viejo);
  assert.deepStrictEqual(J(gs.conPuente({ oficial: viejo }, { oficial: 'x' }, { mun, t: new Date(+ahora + 36e5).toISOString() }, ahora)).oficial, viejo);
  // correo al Centro de Monitoreo: con el puente cuenta la lectura directa (sigue caída); al volver la directa, [RESTABLECIDA]
  const pu = gs.conPuente({ oficial: viejo }, { oficial: 'Address unavailable' }, { mun, t: hace(1) }, ahora);
  let r = J(gs.decidirMonitoreo({ oficial: pu.oficial, errores: { oficial: 'Address unavailable' } }, ahora, {}));
  assert.deepStrictEqual([r.caidas.map(x => [x.k, x.desde])], [[['oficial', hace(120)]]]);
  r = J(gs.decidirMonitoreo({ oficial: { mun, t: hace(0) }, errores: {} }, ahora, { oficial: hace(120) }));
  assert.deepStrictEqual(r.volvieron.map(x => x.k), ['oficial']);
  // el script: doPost deriva 'oficial' al puente con clave; diagnosticoDatos muestra la lectura directa sin el puente
  const gsTxt = fs.readFileSync(path.join(raiz, 'apps-script', 'alertas-smn-apps-script.gs'), 'utf8');
  assert.ok(gsTxt.includes("q && q.accion === 'oficial' ? recibirOficial(q) : anotar(q)") && gsTxt.includes('claveDePuente(q.clave, p.getProperties())') && gsTxt.includes('c.length >= 20'));
  assert.ok(gsTxt.includes('leerExtras(hoy, ahora, {}, pedirUrl, undefined, null)'));
  // los programas del puente leen la dirección y la clave de privado/, nunca del repositorio
  for (const f of ['puente-oficial.ps1', 'puente-oficial.sh']) {
    const t = fs.readFileSync(path.join(raiz, 'herramientas', f), 'utf8');
    assert.ok(t.includes('puente.json') && !/https?:\/\//.test(t), f);
  }
});

prueba('dos equipos puente (27/11): cada uno con su clave, y correo si uno pasa 5 horas sin mandar y cuando vuelve', () => {
  const J = x => JSON.parse(JSON.stringify(x));
  const k1 = 'a'.repeat(24), k2 = 'b'.repeat(30), props = { CLAVE_PUENTE: k1, CLAVE_PUENTE_2: k2 };
  assert.strictEqual(gs.claveDePuente(k1, props), 'CLAVE_PUENTE');
  assert.strictEqual(gs.claveDePuente(k2, props), 'CLAVE_PUENTE_2');
  assert.strictEqual(gs.claveDePuente('otra'.repeat(6), props), '');
  assert.strictEqual(gs.claveDePuente('', { CLAVE_PUENTE: '' }), '', 'sin clave cargada no entra nadie');
  assert.strictEqual(gs.claveDePuente('corta', { CLAVE_PUENTE: 'corta' }), '', 'una clave de menos de 20 caracteres no vale');
  assert.strictEqual(gs.claveDePuente(k1, { CLAVE_PUENTE_2: k2 }), '', 'borrar una propiedad apaga solo ese equipo');
  assert.deepStrictEqual(J(gs.leerJson('nada')), {}); assert.deepStrictEqual(J(gs.leerJson('{"a":1}')), { a: 1 });
  const ahora = new Date('2026-11-27T15:51:00Z'), hace = h => new Date(+ahora - h * 36e5).toISOString(), conf = ['CLAVE_PUENTE', 'CLAVE_PUENTE_2'];
  // los dos al día: nada
  let r = J(gs.decidirPuentes({ CLAVE_PUENTE: hace(1.2), CLAVE_PUENTE_2: hace(0.2) }, ahora, {}, conf));
  assert.deepStrictEqual([r.caidos, r.volvieron, r.avisados], [[], [], {}]);
  // la Raspberry perdió dos turnos (más de 5 h): un correo, una sola vez
  r = J(gs.decidirPuentes({ CLAVE_PUENTE: hace(6), CLAVE_PUENTE_2: hace(0.2) }, ahora, {}, conf));
  assert.deepStrictEqual(r.caidos.map(x => [x.k, x.nombre, x.t]), [['CLAVE_PUENTE', 'la Raspberry', hace(6)]]);
  assert.deepStrictEqual(r.avisados, { CLAVE_PUENTE: hace(6) });
  r = J(gs.decidirPuentes({ CLAVE_PUENTE: hace(7), CLAVE_PUENTE_2: hace(0.2) }, ahora, r.avisados, conf));
  assert.strictEqual(r.caidos.length, 0); assert.deepStrictEqual(Object.keys(r.avisados), ['CLAVE_PUENTE']);
  // vuelve: correo de que volvió y se limpia
  r = J(gs.decidirPuentes({ CLAVE_PUENTE: hace(0.1), CLAVE_PUENTE_2: hace(1) }, ahora, r.avisados, conf));
  assert.deepStrictEqual(r.volvieron.map(x => x.k), ['CLAVE_PUENTE']); assert.deepStrictEqual(r.avisados, {});
  // un equipo que nunca mandó (se está instalando) o sin clave cargada no avisa
  r = J(gs.decidirPuentes({ CLAVE_PUENTE: hace(1) }, ahora, {}, conf));
  assert.deepStrictEqual([r.caidos, r.volvieron], [[], []]);
  r = J(gs.decidirPuentes({ CLAVE_PUENTE: hace(1), CLAVE_PUENTE_2: hace(9) }, ahora, {}, ['CLAVE_PUENTE']));
  assert.strictEqual(r.caidos.length, 0);
  // el script: avisarPuentes corre en cada renovación sin frenarla; recibirOficial anota la hora de cada equipo
  const gsTxt = fs.readFileSync(path.join(raiz, 'apps-script', 'alertas-smn-apps-script.gs'), 'utf8');
  assert.ok(gsTxt.includes("try { console.log('Equipos puente: ' + avisarPuentes(ahora)); } catch (e)"));
  assert.ok(gsTxt.includes("vistos[k] = d.t;") && gsTxt.includes("p.setProperty('puentesVistos', JSON.stringify(vistos));"));
  // el programa de Windows acepta dónde está su configuración (otro equipo)
  const ps1 = fs.readFileSync(path.join(raiz, 'herramientas', 'puente-oficial.ps1'), 'utf8');
  assert.ok(/^param\(\[string\]\$Conf = ''\)$/m.test(ps1) && ps1.includes("Join-Path (Split-Path -Parent $Conf) 'puente.log'"));
});

prueba('correo al equipo técnico del Centro de Monitoreo (24/11): uno por fuente, [CAÍDA] a las 12 horas y [RESTABLECIDA] al volver, con lo que consulta el sitio', () => {
  const ahora = new Date('2026-11-24T17:00:00Z'), hace = h => new Date(ahora - h * 36e5).toISOString();
  const J = x => JSON.parse(JSON.stringify(x)), hora = t => t.slice(5, 16);
  const d = { oficial: { t: hace(100) }, puertos: { t: hace(1) }, localidades: { t: hace(13) }, lluvia: { t: hace(50) }, errores: { oficial: 'Address unavailable: (dirección)' } };
  let r = J(gs.decidirMonitoreo(d, ahora, {}));
  assert.deepStrictEqual(r.caidas.map(x => x.k), ['oficial', 'localidades']);        // la lluvia (Open-Meteo) no es del Centro de Monitoreo
  assert.deepStrictEqual(r.avisadas, { oficial: hace(100), localidades: hace(13) });
  r = J(gs.decidirMonitoreo(d, ahora, r.avisadas));
  assert.deepStrictEqual([r.caidas.length, r.volvieron.length], [0, 0]);             // ya avisadas: no se repite
  r = J(gs.decidirMonitoreo({ oficial: { t: hace(1) }, errores: {} }, ahora, { oficial: hace(100) }));
  assert.deepStrictEqual([r.volvieron.map(x => [x.k, x.desde]), r.avisadas], [[['oficial', hace(100)]], {}]);
  r = J(gs.decidirMonitoreo({ errores: { pluvio: 'no respondió ningún pedido (7)' } }, ahora, {}));
  assert.deepStrictEqual([r.caidas.map(x => x.k), r.caidas[0].desde], [['pluvio'], '']);   // nunca se leyó y da error
  assert.deepStrictEqual(J(gs.decidirMonitoreo({ errores: {} }, ahora, {})).caidas, []);       // sin dirección cargada: no cuenta
  assert.deepStrictEqual(J(gs.leerAvisadas(gs.guardarAvisadas({ oficial: hace(100), pluvio: '' }))), { oficial: hace(100), pluvio: '' });
  assert.strictEqual(gs.errorEnPalabras('Address unavailable: (dirección)'), 'no se pudo conectar con el servidor (Address unavailable: (dirección))');
  assert.ok(gs.errorEnPalabras('HTTP 504').startsWith('el servidor tardó demasiado'));
  assert.strictEqual(gs.lapso(hace(100), ahora), '4 días'); assert.strictEqual(gs.lapso(hace(13), ahora), '13 horas');
  assert.deepStrictEqual(J(gs.decidirMonitoreo({ puertos: { t: hace(11) }, errores: {} }, ahora, {})).caidas, []);   // 11 horas: todavía no
  const x = J(gs.decidirMonitoreo(d, ahora, {})).caidas[0];
  let m = gs.textoMonitoreo(x, false, ahora, 'https://ejemplo.test/municipios', hora);
  assert.strictEqual(m.asunto, '[CAÍDA] Nivel de alerta por municipio – Centro de Monitoreo');
  assert.ok(m.cuerpo.includes('hace 4 días') && m.cuerpo.includes('no se pudo conectar') && m.cuerpo.includes('Qué consulta el sitio: https://ejemplo.test/municipios.'));
  m = gs.textoMonitoreo(Object.assign({}, x, { t: hace(1) }), true, ahora, 'https://ejemplo.test/municipios', hora);
  assert.strictEqual(m.asunto, '[RESTABLECIDA] Nivel de alerta por municipio – estuvo caída 4 días – Centro de Monitoreo');
  const gsTxt = fs.readFileSync(path.join(raiz, 'apps-script', 'alertas-smn-apps-script.gs'), 'utf8');
  assert.ok(gsTxt.includes("getProperty('CORREO_MONITOREO')") && !/sit\.chaco|@chaco\.gob|marianoavalos\.tech@/.test(gsTxt), 'direcciones en las propiedades, no en el archivo');
  assert.ok(/urls\[URL_MONITOREO\[x\.k\]\]/.test(gsTxt), 'la dirección consultada sale de las propiedades del script');
  assert.ok(/try \{ console\.log\('Correo al Centro de Monitoreo: ' \+ avisarMonitoreo/.test(gsTxt), 'nunca frena la renovación');
});

prueba('avisos al celular (5/11): nombres de municipios y fenómenos iguales a los del sitio; temas por localidad', () => {
  assert.deepStrictEqual(JSON.parse(JSON.stringify(vm.runInContext('MUNICIPIOS', gs))), JSON.parse(JSON.stringify(S('GEO.mun.map(m=>m[0])'))));
  assert.deepStrictEqual(JSON.parse(JSON.stringify(vm.runInContext('EV_NOMBRE', gs))), JSON.parse(JSON.stringify(S('SMN_EV'))));
  assert.strictEqual(gs.temaAviso(5, false), 'm5'); assert.strictEqual(gs.temaAviso(69, true), 'm69a');
  for (const t of ['m0', 'm9a', 'm10', 'm69a']) assert.ok(gs.temaValido(t), t);
  for (const t of ['m70', 'm-1', 'm05', 'mx', 'm1n', 'm1an', 'm1 ', 'm1a; x', '', null]) assert.ok(!gs.temaValido(t), String(t));
});

prueba('avisos al celular: qué se avisa, a quién y cuándo (nueva, sube de nivel, amarilla, noche igual para todos, primera vez)', () => {
  const hoy = '2026-11-05', man = '2026-11-06', pas = '2026-11-07';
  const temas = d => d.mensajes.map(x => x.m + ':' + x.temas.join('+')).sort().join(' ');
  const avisar = (al, hora, est) => { const d = gs.decidirAvisos(al, hoy, hora, est); const e = gs.aplicarMarcas(d.estado, d.mensajes, d.mensajes.map(() => true)); return { d, e: JSON.parse(JSON.stringify(e)) }; };
  // primera vez: marca lo que ya estaba y no manda nada
  let r = avisar({ 3: [[hoy, 41, 0, 0, 4, 4, 0]] }, 10, null);
  assert.strictEqual(r.d.mensajes.length, 0, 'la primera vez no avisa'); assert.deepStrictEqual(r.e, { '3|2026-11-05|41': 4 });
  // la misma alerta en la hora siguiente: nada
  r = avisar({ 3: [[hoy, 41, 0, 0, 4, 4, 0]] }, 11, r.e); assert.strictEqual(r.d.mensajes.length, 0, 'no repite');
  // naranja nueva de día: a los dos temas en un solo mensaje
  r = avisar({ 3: [[hoy, 41, 0, 0, 4, 4, 0]], 7: [[pas, 37, 0, 4, 0, 0, 0]] }, 11, r.e);
  assert.strictEqual(temas(r.d), '7:m7+m7a');
  // amarilla nueva: solo a quienes pidieron amarillas
  r = avisar({ 7: [[pas, 37, 0, 4, 0, 0, 0]], 9: [[hoy, 39, 3, 0, 0, 0, 0]] }, 12, r.e);
  assert.strictEqual(temas(r.d), '9:m9a');
  // la amarilla sube a naranja: a todos
  r = avisar({ 9: [[hoy, 39, 3, 4, 0, 0, 0]] }, 13, r.e); assert.strictEqual(temas(r.d), '9:m9+m9a');
  // baja de nivel o se va: nada
  r = avisar({ 9: [[hoy, 39, 3, 0, 0, 0, 0]] }, 14, r.e); assert.strictEqual(r.d.mensajes.length, 0);
  // el cuarto día no se avisa (como el sitio)
  r = avisar({ 9: [['2026-11-08', 41, 4, 0, 0, 0, 0]] }, 15, r.e); assert.strictEqual(r.d.mensajes.length, 0);
  // de noche: lo de pasado mañana espera hasta las 7
  r = avisar({ 20: [[pas, 41, 0, 0, 5, 0, 0]] }, 23, {}); assert.strictEqual(r.d.mensajes.length, 0, 'de noche, lo de pasado mañana espera');
  r = avisar({ 20: [[pas, 41, 0, 0, 5, 0, 0]] }, 3, r.e); assert.strictEqual(r.d.mensajes.length, 0, 'sigue esperando');
  r = avisar({ 20: [[pas, 41, 0, 0, 5, 0, 0]] }, 7, r.e); assert.strictEqual(temas(r.d), '20:m20+m20a', 'a las 7 sale');
  r = avisar({ 20: [[pas, 41, 0, 0, 5, 0, 0]] }, 8, r.e); assert.strictEqual(r.d.mensajes.length, 0, 'y no se repite');
  // de noche sale en el momento: lo de hoy, lo de mañana de madrugada y lo de mañana de 6 a 12; lo de mañana a la tarde espera
  r = avisar({ 21: [[hoy, 41, 0, 0, 0, 4, 0]], 22: [[man, 41, 4, 0, 0, 0, 0]], 23: [[man, 41, 0, 4, 0, 0, 0]], 24: [[man, 41, 0, 0, 4, 0, 0]] }, 22, {});
  assert.strictEqual(temas(r.d), '21:m21+m21a 22:m22+m22a 23:m23+m23a');
  // pasada la medianoche, "hoy" es el día nuevo: lo de la mañana ya cuenta como de hoy
  r = avisar({ 25: [[hoy, 37, 0, 3, 0, 0, 0]] }, 2, {}); assert.strictEqual(temas(r.d), '25:m25a');
  // naranja y amarilla juntas en el mismo municipio: quien pidió amarillas recibe las dos, el resto solo la naranja
  r = avisar({ 30: [[hoy, 41, 0, 4, 0, 0, 1], [hoy, 37, 0, 3, 0, 0, 0]] }, 10, {});
  assert.strictEqual(temas(r.d), '30:m30 30:m30a');
  // los días que pasaron se olvidan
  r = avisar({}, 10, { '1|2026-11-04|41': 4, '1|2026-11-05|41': 4 }); assert.deepStrictEqual(r.e, { '1|2026-11-05|41': 4 });
});

prueba('avisos al celular: una ola de calor se avisa una vez por nivel, no cada día', () => {
  const d1 = '2026-12-01', d2 = '2026-12-02', d3 = '2026-12-03', d4 = '2026-12-04';
  const temas = d => d.mensajes.map(x => x.m + ':' + x.temas.join('+')).sort().join(' ');
  const avisar = (hoy, al, hora, est) => { const d = gs.decidirAvisos(al, hoy, hora, est); const e = gs.aplicarMarcas(d.estado, d.mensajes, d.mensajes.map(() => true)); return { d, e: JSON.parse(JSON.stringify(e)) }; };
  // Cada informe vale desde la tarde (~18 h) hasta la tarde siguiente.
  const inf = (a, b, n) => ({ 5: [[a, 101, 0, 0, n, n, 0], [b, 101, n, n, n, 0, 0]] });
  // día 1 a la tarde: amarilla nueva, solo a quienes pidieron amarillas (una vez, con hoy y mañana)
  let r = avisar(d1, inf(d1, d2, 3), 19, {}); assert.strictEqual(temas(r.d), '5:m5a');
  assert.strictEqual(r.d.mensajes[0].items.length, 2);
  // pasada la medianoche y en la mañana del día 2: nada
  r = avisar(d2, { 5: [[d2, 101, 3, 3, 3, 0, 0]] }, 0, r.e); assert.strictEqual(r.d.mensajes.length, 0);
  // día 2 a la tarde, informe nuevo igual: sigue la misma ola, nada (y queda marcado para el día 3)
  r = avisar(d2, inf(d2, d3, 3), 19, r.e); assert.strictEqual(r.d.mensajes.length, 0, 'no avisa cada día');
  assert.strictEqual(r.e['5|2026-12-03|101'], 3);
  r = avisar(d3, { 5: [[d3, 101, 3, 3, 3, 0, 0]] }, 1, r.e); assert.strictEqual(r.d.mensajes.length, 0, 'ni después de medianoche');
  // día 3 a la tarde: sube a naranja, a todos
  r = avisar(d3, inf(d3, d4, 4), 19, r.e); assert.strictEqual(temas(r.d), '5:m5+m5a');
  // día 4: baja a amarilla, nada
  r = avisar(d4, inf(d4, '2026-12-05', 3), 19, r.e); assert.strictEqual(r.d.mensajes.length, 0);
  // después de un día sin alerta, vuelve: es otra ola y se avisa
  r = avisar('2026-12-06', {}, 19, r.e);
  r = avisar('2026-12-07', inf('2026-12-07', '2026-12-08', 3), 19, r.e); assert.strictEqual(temas(r.d), '5:m5a');
  // las tormentas siguen como siempre: otro día, otro aviso
  r = avisar(d1, { 6: [[d1, 41, 0, 0, 4, 0, 0]] }, 10, {}); r = avisar(d2, { 6: [[d2, 41, 0, 0, 4, 0, 0]] }, 10, r.e);
  assert.strictEqual(temas(r.d), '6:m6+m6a');
});

prueba('avisos al celular: si Firebase falla no se marca, y se reintenta en la hora siguiente', () => {
  const hoy = '2026-11-05', al = { 3: [[hoy, 41, 0, 0, 4, 0, 0]], 4: [[hoy, 41, 0, 0, 4, 0, 0]] };
  const d = gs.decidirAvisos(al, hoy, 10, {});
  const e = JSON.parse(JSON.stringify(gs.aplicarMarcas(d.estado, d.mensajes, d.mensajes.map(x => x.m !== 4))));
  assert.deepStrictEqual(e, { '3|2026-11-05|41': 4 }, 'solo queda marcado lo que salió');
  assert.deepStrictEqual(Array.from(gs.decidirAvisos(al, hoy, 11, e).mensajes, x => x.m), [4]);
});

prueba('avisos al celular: texto del aviso y mensaje para Firebase (abre la localidad al tocarlo)', () => {
  const hoy = '2026-11-05';
  let t = gs.textoAviso(1, [{ m: 1, dia: hoy, ev: 41, nivel: 4, extra: 1, franjas: [0, 0, 4, 4] }], hoy);
  assert.strictEqual(t.titulo, '🟠⛈️ Alerta naranja por tormentas en Barranqueras');
  assert.strictEqual(t.cuerpo, 'Naranja por tormentas con posible granizo: hoy a la tarde y a la noche.\nTocá para ver qué hacer.');
  t = gs.textoAviso(1, [{ m: 1, dia: '2026-11-07', ev: 37, nivel: 3, extra: 0, franjas: [3, 3, 3, 3] }, { m: 1, dia: '2026-11-06', ev: 39, nivel: 5, extra: 2, franjas: [5, 0, 0, 0] }], hoy);
  assert.strictEqual(t.titulo, '🔴 Alertas del SMN en Barranqueras', 'con varias, el color de la más grave');
  assert.strictEqual(t.cuerpo, '💨 Roja por viento con ráfagas: mañana de madrugada.\n🌧️ Amarilla por lluvias: el sábado 7/11 todo el día.\nTocá para ver qué hacer.');
  assert.strictEqual(gs.textoAviso(1, [{ m: 1, dia: hoy, ev: 0, nivel: 3, extra: 0, franjas: [3, 0, 0, 0] }], hoy).titulo, '🟡⚠️ Alerta amarilla en Barranqueras', 'fenómeno desconocido');
  assert.deepStrictEqual(JSON.parse(JSON.stringify(vm.runInContext('EV_ICO', gs))), JSON.parse(JSON.stringify(S('SMN_ICO'))), 'los mismos dibujitos que el sitio');
  const uno = gs.mensajeFcm({ m: 1, temas: ['m1a'], items: [{ m: 1, dia: hoy, ev: 41, nivel: 3, extra: 0, franjas: [3, 0, 0, 0] }] }, hoy).message;
  assert.strictEqual(uno.topic, 'm1a'); assert.strictEqual(uno.condition, undefined);
  assert.strictEqual(uno.webpush.fcm_options.link, 'https://panel-alertas-chaco.netlify.app/?loc=1');
  assert.strictEqual(uno.data.loc, '1'); assert.ok(!('tag' in uno.webpush.notification) && !('renotify' in uno.webpush.notification), 'sin tag: los avisos se acumulan');
  assert.strictEqual(uno.webpush.notification.badge, 'https://panel-alertas-chaco.netlify.app/iconos/badge-96.png');
  const bd = fs.readFileSync(path.join(raiz, 'iconos', 'badge-96.png'));
  assert.ok(bd.toString('latin1', 1, 4) === 'PNG' && bd.readUInt32BE(16) === 96 && bd.readUInt32BE(20) === 96 && bd[25] === 6, 'ícono de la barra: 96 × 96, con transparencia');
  const varios = gs.mensajeFcm({ m: 1, temas: ['m1', 'm1a'], items: [{ m: 1, dia: hoy, ev: 41, nivel: 4, extra: 0, franjas: [4, 0, 0, 0] }] }, hoy).message;
  assert.strictEqual(varios.condition, "'m1' in topics || 'm1a' in topics"); assert.strictEqual(varios.topic, undefined);
});

prueba('avisos al celular: la dirección para anotarse revisa todo y tiene tope diario', () => {
  const id = 'fAbC123_-:'.repeat(15);
  assert.deepStrictEqual(JSON.parse(JSON.stringify(gs.revisarPedido({ accion: 'alta', id, tema: 'm3a', antes: 'm5' }))), { accion: 'alta', id, tema: 'm3a', antes: 'm5' });
  assert.strictEqual(gs.revisarPedido({ accion: 'alta', id, tema: 'm3', antes: 'm3' }).antes, '', 'mismo tema: no se borra');
  for (const [q, err] of [[null, 'formato'], [{ accion: 'otra', id, tema: 'm3' }, 'accion'], [{ accion: 'alta', id: 'corto', tema: 'm3' }, 'id'],
    [{ accion: 'alta', id: id + '/x', tema: 'm3' }, 'id'], [{ accion: 'alta', id, tema: 'm99' }, 'tema'], [{ accion: 'baja', id, tema: 'm3', antes: 'x' }, 'antes']])
    assert.strictEqual(gs.revisarPedido(q).error, err, JSON.stringify(q));
  const base = 'https://fcm.googleapis.com/v1/projects/rios-y-clima-chaco/registrations/' + encodeURIComponent(id) + '/topicSubscriptions';
  assert.deepStrictEqual(JSON.parse(JSON.stringify(gs.pedidosTemas(gs.revisarPedido({ accion: 'alta', id, tema: 'm3a', antes: 'm5' })))),
    [{ url: base + '?topicName=m3a', method: 'post' }, { url: base + '/m5?allowMissing=true', method: 'delete' }]);
  assert.deepStrictEqual(JSON.parse(JSON.stringify(gs.pedidosTemas(gs.revisarPedido({ accion: 'baja', id, tema: 'm3a' })))), [{ url: base + '/m3a?allowMissing=true', method: 'delete' }]);
  assert.ok(!/iid\.googleapis/.test(fs.readFileSync(path.join(raiz, 'apps-script', 'alertas-smn-apps-script.gs'), 'utf8')), 'nunca la vía vieja (Instance ID), que se cierra en 2027');
  let c = gs.contarPedido(null, '2026-11-05'); assert.deepStrictEqual([c.cuenta, c.paso], ['2026-11-05|1', true]);
  c = gs.contarPedido('2026-11-05|5999', '2026-11-05'); assert.deepStrictEqual([c.cuenta, c.paso], ['2026-11-05|6000', true]);
  c = gs.contarPedido('2026-11-05|6000', '2026-11-05'); assert.strictEqual(c.paso, false, 'pasado el tope, no');
  assert.strictEqual(gs.motivoAlarma(2999, 99), '', 'sin alarma');
  assert.ok(gs.motivoAlarma(3000, 0).includes('más de la mitad del tope'));
  assert.ok(gs.motivoAlarma(10, 100).includes('identificadores inventados'));
  { const pr = {}, p = { getProperty: k => pr[k] ?? null, setProperty: (k, v) => { pr[k] = v } }, mails = [], antes = gs.MailApp, su = gs.Session;
    gs.MailApp = { sendEmail: (d, asunto, texto) => mails.push(asunto + ' ' + texto) }; gs.Session = { getEffectiveUser: () => ({ getEmail: () => 'x@y' }) };
    gs.alarmaPedidos(p, '2026-11-21', 100); const m0 = mails.length;
    gs.alarmaPedidos(p, '2026-11-21', 3000); gs.alarmaPedidos(p, '2026-11-21', 3001); const m1 = mails.length;
    pr.rechazos = '2026-11-22|150'; gs.alarmaPedidos(p, '2026-11-22', 5);
    gs.MailApp = antes; gs.Session = su;
    assert.strictEqual(m0, 0, 'pocos pedidos: sin correo'); assert.strictEqual(m1, 1, 'una sola vez por día');
    assert.strictEqual(mails.length, 2, 'al otro día, por los rechazados, otra vez'); assert.ok(mails[1].includes('identificadores inventados') && mails[1].includes('Quien ya está anotado sigue recibiendo')); }
  c = gs.contarPedido('2026-11-04|6000', '2026-11-05'); assert.deepStrictEqual([c.cuenta, c.paso], ['2026-11-05|1', true], 'al otro día empieza de nuevo');
  const man = JSON.parse(fs.readFileSync(path.join(raiz, 'apps-script', 'appsscript.json'), 'utf8'));
  for (const s of ['script.external_request', 'script.send_mail', 'script.scriptapp', 'userinfo.email', 'firebase.messaging']) assert.ok(man.oauthScopes.includes('https://www.googleapis.com/auth/' + s), s);
  const gsTxt = fs.readFileSync(path.join(raiz, 'apps-script', 'alertas-smn-apps-script.gs'), 'utf8');
  assert.ok(gsTxt.includes("if (!r.falla && !r.vacio) { try { console.log('Avisos al celular: ' + avisarAlertas({ alertas: r.frescas }, ahora)); } catch (e)"), 'aislado: nunca frena la renovación ni avisa con datos viejos ni con las alertas conservadas');
});

(async () => {
  // Robot de la lluvia, con Open-Meteo simulado: los municipios fallan y queda la copia anterior
  const { armar } = require('../robot/lluvia.js'), real = global.fetch;
  const dia = Array.from({ length: 14 }, (_, i) => '2026-10-' + String(i + 1).padStart(2, '0'));
  global.fetch = async url => { const n = url.split('latitude=')[1].split('&')[0].split(',').length;
    return n > 6 ? { ok: false, status: 429 } : { ok: true, json: async () => Array.from({ length: n }, () => ({ daily: { time: dia, precipitation_sum: dia.map(() => 2) } })) }; };
  const r = await armar({ datos: { municipios: { t: 'antes' } } }, new Date('2026-10-08T12:00:00Z'), 1);
  global.fetch = real;
  prueba('robot de la lluvia: mismo formato que la copia del servidor, y si falla queda lo anterior', () => {
    assert.strictEqual(r.bien, 1); assert.strictEqual(r.salida.datos.errores.municipios, 'HTTP 429');
    assert.strictEqual(r.salida.datos.municipios.t, 'antes');
    assert.ok(S(`hoy='2026-10-08';var real=Date.now;Date.now=()=>new Date('2026-10-08T12:30:00Z').getTime();var x=delServidor('lluvia',${JSON.stringify(r.salida)});Date.now=real;x`));
  });

  // Robot de la lluvia con temperaturas y tipo de tiempo (23/10/2026): misma consulta, se guardan alineados con los días
  const rl = require('../robot/lluvia.js'), real2 = global.fetch;
  let urls = [];
  global.fetch = async url => { urls.push(url); const n = url.split('latitude=')[1].split('&')[0].split(',').length;
    return { ok: true, json: async () => Array.from({ length: n }, (_, k) => ({ daily: { time: dia, precipitation_sum: dia.map(() => 2),
      temperature_2m_max: dia.map(() => 32.6), temperature_2m_min: dia.map(() => k === 0 ? null : 19.4), weather_code: dia.map(() => 95) } })) }; };
  const rt = await rl.armar(null, new Date('2026-10-08T12:00:00Z'), 1);
  global.fetch = async url => { const n = url.split('latitude=')[1].split('&')[0].split(',').length;
    return { ok: true, json: async () => Array.from({ length: n }, () => ({ daily: { time: dia, precipitation_sum: dia.map(() => 2), temperature_2m_max: [30] } })) }; };
  const rm = await rl.armar(null, new Date('2026-10-08T12:00:00Z'), 1);
  global.fetch = real2;
  prueba('robot de la lluvia: pide máxima, mínima y tipo de tiempo en la misma consulta y los guarda redondeados', () => {
    assert.strictEqual(urls.length, 2);
    urls.forEach(u => assert.ok(u.includes('daily=precipitation_sum,temperature_2m_max,temperature_2m_min,weather_code&past_days=7')));
    const d = rt.salida.datos.lluvia;
    assert.strictEqual(rt.bien, 2); assert.strictEqual(d.tmax.length, 6); assert.strictEqual(d.tmax[0].length, 14);
    assert.strictEqual(d.tmax[0][7], 33); assert.strictEqual(d.tmin[1][7], 19); assert.strictEqual(d.tmin[0][7], null); assert.strictEqual(d.cod[0][7], 95);
    assert.strictEqual(rt.salida.datos.municipios.tmax.length, 70);
    assert.ok(S(`hoy='2026-10-08';var real=Date.now;Date.now=()=>new Date('2026-10-08T12:30:00Z').getTime();var x=delServidor('lluvia',${JSON.stringify(rt.salida)});Date.now=real;x`));
  });
  prueba('robot de la lluvia: si las temperaturas llegan mal, la lluvia se guarda igual, sin ellas', () => {
    assert.strictEqual(rm.bien, 2); assert.strictEqual(rm.salida.datos.lluvia.mm[0][0], 2);
    assert.strictEqual(rm.salida.datos.lluvia.tmax, undefined); assert.strictEqual(rm.salida.datos.municipios.cod, undefined);
  });

  // Robot de la grilla (mapa animado), con Open-Meteo simulado
  const gr = require('../robot/grilla.js'), np = gr.G.nlat * gr.G.nlon;
  const horas = Array.from({ length: 72 }, (_, k) => '2026-10-' + String(11 + Math.floor(k / 24)) + 'T' + String(k % 24).padStart(2, '0') + ':00');
  const resp = Array.from({ length: np }, (_, i) => ({ hourly: { time: horas, precipitation: horas.map((_, k) => i === 5 && k === 30 ? 12.64 : 0.04),
    cloud_cover: horas.map(() => 87), weather_code: horas.map((_, k) => i === 5 && k === 30 ? 95 : 3) } }));
  let pedidosGrilla = [];
  global.fetch = async url => { pedidosGrilla.push(url); return { ok: true, json: async () => resp }; };
  const g1 = await gr.armarGrilla(null, new Date('2026-10-12T12:00:00Z'));
  const g2 = await gr.armarGrilla(g1.salida, new Date('2026-10-12T14:00:00Z'));    // 2 horas después: no pide
  const g3 = await gr.armarGrilla(g1.salida, new Date('2026-10-12T15:00:00Z'));    // 3 horas después: pide
  global.fetch = async () => ({ ok: false, status: 429 });
  const g4 = await gr.armarGrilla(g1.salida, new Date('2026-10-12T18:00:00Z'));    // falla: queda la anterior
  const g5 = await gr.armarGrilla(null, new Date('2026-10-12T18:00:00Z'));         // falla sin anterior: no hay archivo
  global.fetch = real;
  prueba('robot de la grilla: forma compacta, cada 3 horas, y si falla queda la anterior', () => {
    assert.strictEqual(np, 208);
    assert.strictEqual(pedidosGrilla.length, 2); assert.strictEqual(pedidosGrilla[0].split('latitude=')[1].split('&')[0].split(',').length, 208);
    const d = g1.salida.datos;
    assert.strictEqual(d.h0, '2026-10-11T00:00'); assert.strictEqual(d.n, 72);
    assert.strictEqual(d.p[5][30], 126); assert.strictEqual(d.p[0][0], 0); assert.strictEqual(d.nube[0][0], 9);
    assert.deepStrictEqual(d.torm, [[30, 5]]);
    assert.strictEqual(g2.pidio, false); assert.strictEqual(g3.pidio, true); assert.strictEqual(g3.salida.datos.t, '2026-10-12T15:00:00.000Z');
    assert.strictEqual(g4.bien, false); assert.strictEqual(g4.salida.datos.t, '2026-10-12T12:00:00.000Z'); assert.strictEqual(g4.salida.error, 'HTTP 429');
    assert.strictEqual(g5.salida, null);
    // El sitio acepta esa forma y rechaza una rota
    assert.strictEqual(S(`FORMA.grilla(${JSON.stringify(d)})`), true);
    assert.strictEqual(S(`FORMA.grilla(${JSON.stringify({ ...d, p: d.p.slice(1) })})`), false);
    assert.strictEqual(S(`FORMA.grilla(${JSON.stringify({ ...d, torm: [[99, 5]] })})`), false);
    assert.strictEqual(S(`FORMA.grilla(${JSON.stringify({ ...d, h0: 'ayer' })})`), false);
  });

  // Robot del Pacífico: PNG armados acá (transparente = día sin publicar), NASA simulada
  const pc = require('../robot/pacifico.js'), zl = require('zlib');
  const crc = b => { let c = ~0; for (const x of b) { c ^= x; for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1; } return ~c >>> 0; };
  const trozo = (t, d) => { const l = Buffer.alloc(4), r = Buffer.alloc(4), td = Buffer.concat([Buffer.from(t, 'latin1'), d]); l.writeUInt32BE(d.length); r.writeUInt32BE(crc(td)); return Buffer.concat([l, td, r]); };
  // png(tipo, profundidad, filas de bytes ya armadas, tRNS opcional), 4x2, filtro 1 (Sub) en la segunda fila para probar el desfiltrado
  const png = (tipo, prof, filas, trns) => {
    const ih = Buffer.alloc(13); ih.writeUInt32BE(4, 0); ih.writeUInt32BE(2, 4); ih[8] = prof; ih[9] = tipo;
    const bpp = Math.max(1, ({ 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[tipo] * prof) >> 3);
    const datos = Buffer.concat(filas.map((f, y) => { const b = Buffer.from(f); if (y === 0) return Buffer.concat([Buffer.from([0]), b]);
      const s = Buffer.from(b.map((v, x) => (v - (x >= bpp ? b[x - bpp] : 0)) & 255)); return Buffer.concat([Buffer.from([1]), s]); }));
    return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), trozo('IHDR', ih), ...(trns ? [trozo('PLTE', Buffer.alloc(6)), trozo('tRNS', Buffer.from(trns))] : []), trozo('IDAT', zl.deflateSync(datos)), trozo('IEND', Buffer.alloc(0))]);
  };
  const rgbaVacio = png(6, 8, [Array(16).fill(0), Array(16).fill(0)]);
  const rgbaAlgo = png(6, 8, [Array(16).fill(0), [0, 0, 0, 0, 0, 0, 0, 0, 200, 30, 10, 255, 0, 0, 0, 0]]);
  const palVacio = png(3, 8, [[0, 0, 0, 0], [0, 0, 0, 0]], [0, 255]), palAlgo = png(3, 8, [[0, 0, 0, 0], [0, 0, 1, 0]], [0, 255]);
  const pal2Algo = png(3, 2, [[0b00000000], [0b00000100]], [0, 255]);   // 2 bits por punto: el tercero de la fila 2 es el color 1
  const jpg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(80000, 7)]);
  let nasa = [], publicados = new Set(['2026-10-17']);
  global.fetch = async url => { nasa.push(url); const d = /TIME=([\d-]+)/.exec(url)[1];
    const b = url.includes('FORMAT=image/png') ? (publicados.has(d) ? rgbaAlgo : rgbaVacio) : jpg;
    return { ok: true, arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.length) }; };
  const p1 = await pc.armarPacifico(null, new Date('2026-10-19T15:00:00Z'));
  const pedidos1 = nasa.length; nasa = [];
  const p2 = await pc.armarPacifico(p1.salida, new Date('2026-10-25T15:00:00Z'));            // 6 días: no pide
  publicados = new Set();
  const p3 = await pc.armarPacifico(p1.salida, new Date('2026-10-26T16:00:00Z'));            // 7 días y la NASA sin imágenes: queda la anterior
  const p4 = await pc.armarPacifico(p3.salida, new Date('2026-10-26T20:00:00Z'));            // 4 horas después: no reintenta
  publicados = new Set(['2026-10-24']);
  const p5 = await pc.armarPacifico(p3.salida, new Date('2026-10-26T22:30:00Z'));            // 6 horas y media: reintenta y la consigue
  global.fetch = async () => ({ ok: false, status: 503 });
  const p6 = await pc.armarPacifico(null, new Date('2026-10-19T15:00:00Z'));                 // falla sin anterior: no hay archivo
  global.fetch = async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(10) });
  const p7 = await pc.armarPacifico(null, new Date('2026-10-19T15:00:00Z'));                 // respuesta rota
  global.fetch = real;
  prueba('robot del Pacífico: imagen de la NASA cada 7 días, salta los días sin publicar y si falla queda la anterior', () => {
    assert.strictEqual(pc.CADA_D, 7);
    assert.strictEqual(pc.pngTieneAlgo(rgbaVacio), false); assert.strictEqual(pc.pngTieneAlgo(rgbaAlgo), true);
    assert.strictEqual(pc.pngTieneAlgo(palVacio), false); assert.strictEqual(pc.pngTieneAlgo(palAlgo), true); assert.strictEqual(pc.pngTieneAlgo(pal2Algo), true);
    assert.strictEqual(p1.bien, true); assert.strictEqual(p1.salida.json.dia, '2026-10-17', 'ayer (18/10) sin publicar: usa el 17/10');
    assert.strictEqual(pedidos1, 3, 'dos pruebas chicas y la imagen');
    assert.deepStrictEqual(Object.keys(p1.salida.json).sort(), ['dia', 'error', 'fuente', 'img', 't']); assert.strictEqual(p1.salida.json.img, 'pacifico.jpg');
    assert.ok(p1.salida.jpg.equals(jpg));
    assert.strictEqual(p2.pidio, false); assert.strictEqual(nasa.length, 7, 'p3: 4 pruebas sin imagen; p5: 2 pruebas y la imagen');
    assert.strictEqual(p3.bien, false); assert.strictEqual(p3.salida.json.dia, '2026-10-17'); assert.ok(/últimos 4 días/.test(p3.salida.json.error)); assert.ok(p3.salida.jpg.equals(jpg));
    assert.strictEqual(p4.pidio, false); assert.strictEqual(p4.salida.json.dia, '2026-10-17');
    assert.strictEqual(p5.bien, true); assert.strictEqual(p5.salida.json.dia, '2026-10-24'); assert.strictEqual(p5.salida.json.error, null); assert.strictEqual(p5.salida.json.intento, undefined);
    assert.strictEqual(p6.salida, null); assert.strictEqual(p6.error, 'HTTP 503');
    assert.strictEqual(p7.bien, false); assert.strictEqual(p7.salida, null);
    // Mismo recorte y tamaño que pedía la página
    assert.ok(pc.urlImagen('2026-10-17').includes('BBOX=-180,-40,-35,25&WIDTH=870&HEIGHT=390&FORMAT=image/jpeg&TIME=2026-10-17&TRANSPARENT=FALSE&BGCOLOR=0x8C978B'));
    assert.ok(html.includes("pacUrl(d,'-180,-40,-35,25',870,390,'jpeg')+'&TRANSPARENT=FALSE&BGCOLOR=0x8C978B'"));
  });

  // La página nunca le pide la lluvia a Open-Meteo: usa la copia del robot aunque esté atrasada
  S(`var llamadas=[];fetch=u=>{llamadas.push(String(u));return Promise.reject(new Error('sin red'))};
     var copiaRobot=h=>{const t=new Date(Date.now()-h*36e5),d0=diaAR(t),dias=Array.from({length:14},(_,i)=>masDias(d0,i-7));
       return {datos:{lluvia:{t:t.toISOString(),dias,mm:LOCS.map(()=>Array(14).fill(1))}}}};`);
  S(`hoy=diaAR(new Date(Date.now()-3*36e5));LLU_P=Promise.resolve(copiaRobot(3));SRV_P=Promise.resolve(null);delete D.lluvia`);
  await S(`cargar('lluvia')`);
  const atrasada = S(`({vivo:D.lluvia.vivo,robot:!!D.lluvia.robot,horas:Math.round((Date.now()-D.lluvia.t)/36e5)})`);
  S(`hoy=masDias(diaAR(new Date()),1);LLU_P=Promise.resolve(copiaRobot(0));delete D.lluvia`);
  await S(`cargar('lluvia')`);
  const deAyer = S(`({vivo:D.lluvia.vivo,robot:!!D.lluvia.robot,cambioDia:D.lluvia.cambioDia})`);
  S(`hoy=diaAR(new Date());LLU_P=Promise.resolve(null);delete D.lluvia;M.todos=null`);
  await S(`cargar('lluvia')`);
  const sinCopia = S(`({datos:D.lluvia.datos,error:!!D.lluvia.error})`);
  await S(`cargarTodos()`);
  prueba('lluvia: nunca se consulta Open-Meteo desde la página, y la copia atrasada se usa con su hora', () => {
    assert.deepStrictEqual(JSON.parse(JSON.stringify(atrasada)), { vivo: true, robot: false, horas: 3 });
    assert.deepStrictEqual(JSON.parse(JSON.stringify(deAyer)), { vivo: false, robot: true, cambioDia: true }, 'recién pasada la medianoche: copia de ayer con menos de 2 horas');
    assert.strictEqual(sinCopia.datos, null); assert.ok(sinCopia.error);
    assert.strictEqual(S(`M.todos`), 'error');
    assert.deepStrictEqual(S(`llamadas.filter(u=>u.includes('api.open-meteo.com'))`).length, 0);
  });

  // Script: lanza el robot con la clave guardada, la clave sobrevive al guardado y no sale por la dirección pública
  const props = { GITHUB_TOKEN: 'clave-de-prueba' }, pedidos = [];
  gs.PropertiesService = { getScriptProperties: () => ({
    getProperty: k => props[k] == null ? null : props[k], getProperties: () => Object.assign({}, props),
    setProperties: (o, borrar) => { if (borrar) for (const k in props) delete props[k]; Object.assign(props, o); },
    deleteProperty: k => { delete props[k]; }, setProperty: (k, v) => { props[k] = v; } }) };
  gs.UrlFetchApp = { fetch: (u, o) => { pedidos.push({ u, o }); return { getResponseCode: () => 204, getContentText: () => '' }; } };
  gs.ContentService = { createTextOutput: t => ({ setMimeType: () => t }), MimeType: {} };
  const lanzado = vm.runInContext('lanzarRobot()', gs);
  vm.runInContext(`guardar('x'.repeat(20000)); guardar(JSON.stringify({a:1}))`, gs);   // el segundo guardado es más corto: no deben quedar partes del primero
  const publico = vm.runInContext('doGet()', gs);
  delete props.GITHUB_TOKEN;
  const sinClave = vm.runInContext('lanzarRobot()', gs);
  // Correo de aviso: uno solo por caída, y otra vez disponible cuando la lluvia vuelve
  const correos = []; let copiaT = '2026-10-06T12:00:00Z';
  gs.UrlFetchApp = { fetch: () => ({ getResponseCode: () => 200, getContentText: () => JSON.stringify({ datos: { lluvia: { t: copiaT } } }) }) };
  gs.MailApp = { sendEmail: (a, asunto, texto) => correos.push({ a, asunto, texto }) };
  gs.Session = { getEffectiveUser: () => ({ getEmail: () => 'yo@ejemplo.com' }) };
  gs.Utilities = { formatDate: () => '6/10 09:00' };
  const dia8 = "new Date('2026-10-08T12:00:00Z')";
  const pasos = [vm.runInContext(`avisarLluvia(${dia8},'sin clave')`, gs), vm.runInContext(`avisarLluvia(${dia8},'sin clave')`, gs)];
  copiaT = '2026-10-08T11:00:00Z'; pasos.push(vm.runInContext(`avisarLluvia(${dia8},'bien')`, gs));
  copiaT = '2026-10-06T12:00:00Z'; pasos.push(vm.runInContext(`avisarLluvia(${dia8},'bien')`, gs));
  delete props.avisoLluvia;
  prueba('script: correo cuando la lluvia no se renueva, una sola vez por caída', () => {
    assert.deepStrictEqual(pasos, ['avisar', '', 'limpiar', 'avisar']); assert.strictEqual(correos.length, 2);
    assert.strictEqual(correos[0].a, 'yo@ejemplo.com'); assert.ok(correos[0].texto.includes('sin clave'));
  });
  prueba('script: lanza el robot de la lluvia y no pierde ni muestra la clave', () => {
    assert.strictEqual(lanzado, 'bien'); assert.strictEqual(pedidos.length, 1);
    assert.ok(pedidos[0].u.endsWith('/actions/workflows/lluvia.yml/dispatches'));
    assert.strictEqual(pedidos[0].o.headers.Authorization, 'Bearer clave-de-prueba');
    assert.strictEqual(JSON.parse(pedidos[0].o.payload).ref, 'main');
    assert.strictEqual(publico, '{"a":1}'); assert.ok(!publico.includes('clave'));
    assert.deepStrictEqual(Object.keys(props).sort(), ['p0', 'partes']);
    assert.strictEqual(sinClave, 'sin clave'); assert.strictEqual(pedidos.length, 1);
  });
  prueba('mapa del Pacífico: la explicación sigue al ONI', () => {
  const e = {}; elementos.pacNino = e;
  const con = v => { S(`ONI[ONI.length-1][2]=${v};pintarNino()`); return e.textContent; };
  const orig = S('ONI[ONI.length-1][2]');
  assert.ok(con(2.1).includes('es El Niño'));
  assert.ok(con(0.2).startsWith('Cuando hay El Niño'));
  assert.ok(con(-0.8).includes('La Niña'));
  con(orig); delete elementos.pacNino;
});

prueba('Yacyretá: el último valor en una frase (sin gráfico) y cómo pesa en el pronóstico; explicaciones del río', () => {
    const l = (h, obs) => S(`hoy='${h}';D.yacy={datos:{obs:${JSON.stringify(obs)}},vivo:true,t:new Date()};lineaYacy()`);
    const o = [['2026-10-06', 21800], ['2026-10-12', 27200], ['2026-10-13', 32830]];
    // 23/10 (Mariano): título "Yacyretá" a secas; lo medido y lo estimado en tono neutro. 4/11: en un desplegable cerrado que ya dice cuánto sale
    assert.strictEqual(l('2026-10-13', o), '<details class="det" id="d-rio-yacy"><summary>Yacyretá: sale 32.800 m³ de agua por segundo</summary><div class="yacy">'
      + '<dl class="datos"><div><dt>Sale de la represa</dt><dd>32.800</dd></div><div><dt>Normal para octubre</dt><dd>unos 13.100</dd></div></dl>'
      + '<p>Medido hoy. Esa agua tarda unos 3 días en llegar a Barranqueras; el INA la incluye en su pronóstico.</p>'
      + '<p>Para el río junto a la represa, el INA considera alto un caudal desde 25.000 m³ por segundo. Para la costa del Chaco valen los niveles de Barranqueras.</p>'
      + '<p class="meta">Fuente: Entidad Binacional Yacyretá, vía INA.</p></div></details>');
    assert.ok(!/triple|doble|evacuación|alarma|peligro/.test(l('2026-10-13', o)), 'tono neutro: sin palabras que alarmen');
    // niveles del INA para Yacyretá: solo se nombran desde la alerta, y nunca cambian colores
    assert.deepStrictEqual(JSON.parse(S('JSON.stringify(YACY_NIVEL)')), { alerta: 25000, evac: 30000 });
    assert.strictEqual(S(`yacyNivel(24900)`), '');
    assert.ok(S(`yacyNivel(27000)`).includes('el INA considera alto un caudal desde 25.000'));
    assert.strictEqual(S(`yacyNivel(30000)`), S(`yacyNivel(27000)`));
    assert.ok(!/YACY_NIVEL/.test(codigo.slice(codigo.indexOf('function riesgoRio'), codigo.indexOf('function riesgoRio') + 3000)), 'no entra en el color del río');
    assert.ok(l('2026-10-14', o).includes('Medido ayer, martes 13/10.'));       // el dato de hoy todavía no está
    assert.strictEqual(S('YACY_NORMAL.length'), 12);
    assert.strictEqual(l('2026-10-18', o), '');                                    // más de 4 días: no se muestra
    assert.strictEqual(S(`D.yacy={datos:null};lineaYacy()`), '');
    assert.ok(!/graficoYacy|yacySvg/.test(codigo), 'sin gráfico de Yacyretá');
    // dónde está el río respecto de sus niveles, en centímetros
    const sit = h => S(`rioSit(${h},NIVEL)`);
    assert.strictEqual(sit(6.98), 'Está 48 cm arriba del nivel de evacuación (6,50 m).');
    assert.strictEqual(sit(6.5), 'Llegó al nivel de evacuación (6,50 m).');
    assert.strictEqual(sit(6.2), 'Está 20 cm arriba del nivel de alerta (6,00 m). Le faltan 30 cm para el de evacuación (6,50 m).');
    assert.strictEqual(sit(5.4), 'Le faltan 60 cm para el nivel de alerta (6,00 m) y 1,10 m para el de evacuación (6,50 m).');
    assert.strictEqual(sit(7.6), 'Está 1,10 m arriba del nivel de evacuación (6,50 m).');
    // dos desplegables cerrados: cómo leer los números y cómo se calculan los del INA
    const leer = S('RIO_LEER()'), prono = S('RIO_PRONO()');
    assert.ok(leer.startsWith('<details class="det" id="d-rio-numeros"><summary>¿Cómo leer estos números?</summary>'));
    for (const t of ['regla del puerto de Barranqueras', 'Alerta (6,00 m)', 'Evacuación (6,50 m)', 'unos 9,50 m']) assert.ok(leer.includes(t), t);
    assert.ok(prono.startsWith('<details class="det" id="d-rio-prono"><summary>¿Cómo se calculan estos números?</summary>'));
    for (const t of ['lo que suelta Yacyretá', 'unos 3 días', 'Iguazú', 'río Paraguay', 'lluvia prevista', 'altura más probable', 'el rango', 'martes y los viernes', 'no calcula nada propio', 'usa la lectura real']) assert.ok(prono.includes(t), t);
    assert.ok(!/alerta naranja/.test(leer + prono), 'el río nunca dice "alerta naranja"');
  });

  // Muchas visitas: la página nunca consulta las fuentes; usa la copia de GitHub, el script de respaldo o lo guardado
  S(`var llamadas=[];fetch=u=>{llamadas.push(String(u));return Promise.reject(new Error('sin red'))}`);
  const copiaRio = h => `{robot:{t:new Date(Date.now()-${h}*36e5).toISOString()},datos:{rio:{t:new Date(Date.now()-${h}*36e5).toISOString(),obs:[[diaAR(new Date()),5.1]],hora:null,act:null}}}`;
  S(`hoy=diaAR(new Date());SRV_P=Promise.resolve(${copiaRio(5)});delete D.rio;localStorage.getItem=()=>null`);
  await S(`cargar('rio')`);
  const rioViejo = S(`({h:D.rio.datos.obs[0][1],vivo:D.rio.vivo,robot:!!D.rio.robot,horas:Math.round((Date.now()-D.rio.t)/36e5)})`);
  // Lo guardado en el dispositivo es más nuevo que la copia: se usa eso
  S(`localStorage.getItem=k=>k==='anc:rio'?JSON.stringify({t:new Date(Date.now()-36e5).toISOString(),datos:{obs:[[diaAR(new Date()),5.3]],hora:null,act:null}}):null;delete D.rio`);
  await S(`cargar('rio')`);
  const rioMem = S(`({h:D.rio.datos.obs[0][1],vivo:D.rio.vivo})`);
  S(`localStorage.getItem=()=>null;SRV_P=Promise.resolve(null);delete D.rio`);
  await S(`cargar('rio')`);
  const rioNada = S(`({datos:D.rio.datos,error:!!D.rio.error})`);
  // Medida: la copia vieja cuenta como al día (cada estación lleva su hora)
  S(`SRV_P=Promise.resolve({robot:{t:new Date(Date.now()-5*36e5).toISOString()},datos:{medida:{t:new Date(Date.now()-5*36e5).toISOString(),e:[['X',-27,-59,new Date().toISOString(),1,2,0]]}}});delete D.medida`);
  await S(`cargar('medida')`);
  const medidaVieja = S(`D.medida.vivo`);
  prueba('muchas visitas: la página nunca consulta al INA ni a Open-Meteo; con la copia vieja muestra su hora', () => {
    for (const f of ['alerta.ina.gob.ar', 'api.open-meteo.com', 'cpc.ncep.noaa.gov', 'ssl.smn.gob.ar/CAP']) assert.ok(!codigo.includes(f), 'la página no tiene la dirección de ' + f);
    assert.deepStrictEqual(JSON.parse(JSON.stringify(rioViejo)), { h: 5.1, vivo: false, robot: true, horas: 5 });
    assert.deepStrictEqual(JSON.parse(JSON.stringify(rioMem)), { h: 5.3, vivo: false });
    assert.strictEqual(rioNada.datos, null); assert.ok(rioNada.error);
    assert.strictEqual(medidaVieja, true);
    assert.strictEqual(S('llamadas.length'), 0, 'no pidió nada');
  });

  // Copia de GitHub primero; el script solo si la copia falta o es vieja
  const pide = async (gh, sc) => S(`llamadas=[];getJSON=u=>{llamadas.push(u.includes('raw.githubusercontent.com')?'github':u.includes('script.google.com')?'script':u);
      const r=u.includes('raw.githubusercontent.com')?${gh}:${sc};return r?Promise.resolve(r):Promise.reject(new Error('falla'))};
    leerCopias().then(j=>({de:j&&j.de,llamadas}))`);
  const ct = (de, h) => `{de:'${de}',robot:{t:new Date(Date.now()-${h}*36e5).toISOString()},capturado:new Date().toISOString(),datos:{}}`;
  const c1 = await pide(ct('github', 0.5), ct('script', 0));
  const c2 = await pide(ct('github', 3), ct('script', 0));
  const c3 = await pide(ct('github', 3), 'null');
  const c4 = await pide('null', ct('script', 0));
  const c5 = await pide(`{error:'x'}`, `{error:'y'}`);
  const c6 = await pide(ct('github', 3), ct('script', 5));
  prueba('copias: primero GitHub; el script de Google solo si la copia de GitHub falta o tiene más de 2 horas', () => {
    assert.deepStrictEqual(JSON.parse(JSON.stringify(c1)), { de: 'github', llamadas: ['github'] });
    assert.deepStrictEqual(JSON.parse(JSON.stringify(c2)), { de: 'script', llamadas: ['github', 'script'] });
    assert.strictEqual(c3.de, 'github');      // el script no responde: queda la copia vieja
    assert.strictEqual(c4.de, 'script');
    assert.strictEqual(c5.de, undefined);     // una respuesta de error no se usa
    assert.strictEqual(c6.de, 'github');      // el script trae algo más viejo: queda la de GitHub
  });

  // Robot de la copia del servidor
  const sv = require('../robot/servidor.js');
  const copiaSv = (t, extra) => Object.assign({ robot: { t }, capturado: t, fechas: ['2026-10-14'], areas: [0], alertas: {}, datos: { rio: {} } }, extra || {});
  const correr = async (anterior, respuesta) => { global.fetch = async () => respuesta instanceof Error ? Promise.reject(respuesta)
      : { ok: true, text: async () => typeof respuesta === 'string' ? respuesta : JSON.stringify(respuesta) };
    const r = await sv.armarCopia(anterior, 'https://script.google.com/macros/s/x/exec', 1); global.fetch = real; return r; };
  const ant = copiaSv('2026-10-14T12:00:00Z');
  const s1 = await correr(ant, copiaSv('2026-10-14T13:00:00Z'));
  const s2 = await correr(ant, copiaSv('2026-10-14T11:00:00Z'));
  const s3 = await correr(ant, '<html>error</html>');
  const s4 = await correr(ant, { error: 'algo' });
  const s5 = await correr(null, new Error('sin red'));
  const s6 = await correr(ant, copiaSv('2026-10-14T13:00:00Z', { areas: 'x' }));
  prueba('robot de la copia: guarda solo una copia completa y más nueva; si no, queda la anterior', () => {
    assert.strictEqual(s1.salida.robot.t, '2026-10-14T13:00:00Z'); assert.ok(s1.bien);
    assert.strictEqual(s2.salida, ant); assert.ok(s2.bien);
    for (const x of [s3, s4, s6]) { assert.strictEqual(x.salida, ant); assert.strictEqual(x.bien, false); }
    assert.strictEqual(s5.salida, null); assert.strictEqual(s5.bien, false);
    assert.strictEqual(sv.urlScript(), S('SMN_URL'), 'la dirección del script sale de la página');
    assert.ok(S(`copiaVale(${JSON.stringify(s1.salida)})`), 'la página acepta lo que guarda el robot');
  });
  prueba('robot de la copia: avisa si la copia del script de Google tiene más de 6 horas (el script puede estar detenido)', () => {
    const ahora = new Date('2026-10-14T20:00:00Z');
    assert.strictEqual(sv.AVISO_H, 6);
    assert.strictEqual(sv.atrasada(copiaSv('2026-10-14T15:00:00Z'), ahora), false, '5 horas: todavía no avisa');
    assert.strictEqual(sv.atrasada(copiaSv('2026-10-14T13:30:00Z'), ahora), true, 'seis horas y media: avisa');
    assert.strictEqual(sv.atrasada(null, ahora), true, 'sin ninguna copia: avisa');
    const yml = fs.readFileSync(path.join(raiz, '.github', 'workflows', 'lluvia.yml'), 'utf8');
    assert.ok(/id: copia\n/.test(yml) && yml.includes("if: steps.copia.outputs.atrasada == 'si'"), 'la tarea lee el aviso del robot y termina con error');
    assert.ok(yml.indexOf('name: Guardar en la rama datos') < yml.indexOf('steps.copia.outputs.atrasada'), 'primero guarda la copia, después avisa');
  });
  // Valores imposibles (21/11/2026): el robot los saca antes de guardar y la página los rechaza si igual llegan.
  const rv = require('../robot/revisar.js');
  const sana = () => ({ robot: { t: '2026-11-21T12:00:00Z' }, capturado: '2026-11-21T12:00:00Z', fechas: ['2026-11-21', '2026-11-22'], areas: [0], alertas: { 0: [['2026-11-22', 41, 3, 0, 0, 0, 1]] },
    datos: { rio: { obs: [['2026-11-18', 5.9], ['2026-11-19', 5.85], ['2026-11-20', 5.8], ['2026-11-21', 5.75]] },
      bermejo: { obs: [['2026-11-20', 2.4], ['2026-11-21', 3.9]] },
      puertos: { v: 5.71, est: [['Iguazú', 'Iguazú', 20.3, '2026-11-21T15:00:00Z', 0, -20], ['Colorado', 'Bermejo', 2.72, '2026-11-21T12:00:00Z', null, -2]] },
      pluvio: { dias: ['2026-11-15', '2026-11-16', '2026-11-17', '2026-11-18', '2026-11-19', '2026-11-20', '2026-11-21'], lug: [['Basail', -27.888, -59.281, [0, 8, 0, 37, 0, 0, 0]], ['Charadai', -27.655, -59.862, [0, 0, 4, 11, 0, 0, 0]]] },
      localidades: { dia: '2026-11-20', loc: [['Isla del Cerrito', 3, -27.293, -58.618, 'río Paraná']] },
      prono: { emitido: '2026-11-20T03:00:00Z', p: [['2026-11-24', 5.3, 5.61, 6.1]] } } });
  prueba('datos imposibles: con datos sanos el robot no cambia nada', () => {
    const x = rv.revisar(sana());
    assert.deepStrictEqual(x.datos, sana().datos, 'el Bermejo puede subir 1,5 m en un día');
    assert.deepStrictEqual(x.revision.claves, []);
  });
  prueba('datos imposibles: el robot saca solo lo que no puede ser y anota qué', () => {
    const j = sana(), d = j.datos;
    d.rio.obs[1][1] = 45;                         // fuera de rango
    d.rio.obs.push(['2026-11-22', 7.2]);          // salto de 1,45 m en el último día
    d.puertos.est[1][2] = 999; d.puertos.v = -50;
    d.pluvio.lug[0][3][2] = 9999;
    d.localidades.loc.push(['Otra parte', 3, 40, 2, 'río']);
    d.prono.p[0] = ['2026-11-24', 6.1, 5.61, 5.3];  // mínimo mayor que el máximo
    j.alertas[1] = [['<b>', 41, 3]]; j.fechas.push('mañana');
    const x = rv.revisar(j), e = x.datos;
    assert.deepStrictEqual(e.rio.obs.map(p => p[0]), ['2026-11-18', '2026-11-20', '2026-11-21']);
    assert.deepStrictEqual(e.puertos.est.map(p => p[0]), ['Iguazú']); assert.strictEqual(e.puertos.v, undefined);
    assert.deepStrictEqual(e.pluvio.lug.map(p => p[0]), ['Charadai']);
    assert.strictEqual(e.localidades.loc.length, 1);
    assert.strictEqual(e.prono, undefined, 'el pronóstico se saca entero: la página usa el último bueno');
    assert.deepStrictEqual(x.alertas[1], []); assert.deepStrictEqual(x.fechas, ['2026-11-21', '2026-11-22']);
    assert.deepStrictEqual(x.revision.claves, ['localidades:Otra parte', 'pluvio:Basail', 'prono', 'puertos:Colorado', 'puertos:v', 'rio:2026-11-19', 'rio:2026-11-22', 'smn:1', 'smn:fechas']);
    assert.ok(x.revision.detalle.some(t => t.includes('45')), 'el detalle dice el valor');
    for (const k of ['rio', 'puertos', 'pluvio', 'localidades']) assert.ok(S(`FORMA.${k}(${JSON.stringify(e[k])})`), 'la página acepta lo que deja el robot: ' + k);
    assert.ok(S(`copiaVale(${JSON.stringify(x)})`));
  });
  prueba('datos imposibles: avisa por correo solo cuando el problema es nuevo', () => {
    const malo = sana(); malo.datos.pluvio.lug[0][3][2] = 9999;
    const a = rv.revisar(malo), b = rv.revisar(malo);
    assert.deepStrictEqual(rv.nuevas(a, null), ['pluvio:Basail']);
    assert.deepStrictEqual(rv.nuevas(b, a), [], 'la hora siguiente, con el mismo problema, no vuelve a avisar');
    assert.deepStrictEqual(rv.nuevas(rv.revisar(sana()), a), []);
    const yml = fs.readFileSync(path.join(raiz, '.github', 'workflows', 'lluvia.yml'), 'utf8');
    assert.ok(yml.includes("if: steps.copia.outputs.raro == 'si'") && yml.indexOf('name: Guardar en la rama datos') < yml.indexOf('steps.copia.outputs.raro'), 'primero guarda la copia limpia, después avisa');
    assert.ok(fs.readFileSync(path.join(raiz, 'robot', 'servidor.js'), 'utf8').includes("'raro=si"));
  });
  prueba('datos imposibles: la página los rechaza aunque lleguen sin pasar por el robot', () => {
    const d = sana().datos, F = (k, v) => S(`FORMA.${k}(${JSON.stringify(v)})`);
    for (const k of ['rio', 'puertos', 'pluvio', 'localidades', 'prono']) assert.ok(F(k, d[k]), 'sano: ' + k);
    assert.ok(!F('rio', { obs: [['2026-11-21', 45]] }));
    assert.ok(!F('puertos', { est: [['X', 'Paraná', 999, '2026-11-21T12:00:00Z', null, 0]] }));
    assert.ok(!F('pluvio', Object.assign({}, d.pluvio, { lug: [['X', -27, -59, [0, 0, 9999, 0, 0, 0, 0]]] })));
    assert.ok(!F('localidades', { dia: '2026-11-20', loc: [['X', 3, 40, 2, 'río']] }));
    assert.ok(!F('prono', { emitido: '2026-11-20T03:00:00Z', p: [['2026-11-24', 5, 99, 6]] }));
    assert.ok(!F('lluvia', { dias: ['2026-11-21'], mm: S('LOCS').map(() => [-1]) }));
    assert.ok(!F('medida', { t: '2026-11-21T12:00:00Z', e: [['X', -27, -59, '2026-11-21T12:00:00Z', 9999, 9999, 0]] }));
    const smn = { areas: S('GEO.mun').map((m, i) => i), alertas: {}, fechas: ['2026-11-21'], capturado: '2026-11-21T12:00:00Z', emitido: '2026-11-21T12:00:00Z' };
    assert.ok(S(`smnVale(${JSON.stringify(smn)})`));
    assert.ok(!S(`smnVale(${JSON.stringify(Object.assign({}, smn, { fechas: ['<img>'] }))})`), 'fechas raras');
    assert.ok(!S(`smnVale(${JSON.stringify(Object.assign({}, smn, { alertas: { 0: [['2026-11-21', '<b>x</b>', 3]] } }))})`), 'renglones con texto');
  });
  // Cambios bruscos (21/11/2026): no se sacan, solo se avisa una vez.
  const EST = [['Barranqueras', 'Paraná', 5.7, '2026-11-21T12:00:00Z', null, 0]];
  const conOficial = (t, niv, extra) => { const j = sana(); j.datos.oficial = { t, mun: {} };
    for (let i = 0; i < 70; i++) j.datos.oficial.mun['M' + i] = typeof niv === 'function' ? niv(i) : niv;
    Object.assign(j.datos, extra || {}); return rv.revisar(j); };
  prueba('cambios bruscos: con cambios normales no avisa', () => {
    const a = conOficial('2026-11-21T08:00:00Z', 0, { puertos: { v: 5.71, hora: '2026-11-21T12:00:00Z', est: EST } });
    const b = conOficial('2026-11-21T14:00:00Z', i => i < 5 ? 1 : 0, { puertos: { v: 5.69, hora: '2026-11-21T15:00:00Z', est: EST } });
    assert.deepStrictEqual(rv.comparar(b, a).claves, [], '5 municipios suben un nivel y el río baja 2 cm');
    assert.deepStrictEqual(rv.comparar(a, null).claves, [], 'sin copia anterior no compara');
    assert.deepStrictEqual(rv.comparar(a, a).claves, [], 'la misma lectura no cuenta');
  });
  prueba('cambios bruscos: muchos municipios juntos, saltos grandes, río de golpe y lluvia muy fuerte', () => {
    const a = conOficial('2026-11-21T08:00:00Z', 0, { puertos: { v: 5.71, hora: '2026-11-21T12:00:00Z', est: EST } });
    const todos = conOficial('2026-11-21T14:00:00Z', 3);
    assert.ok(rv.comparar(todos, a).detalle[0].includes('70 municipios'), 'los 70 a nivel 3 de golpe');
    assert.deepStrictEqual(rv.comparar(conOficial('2026-11-21T14:00:00Z', i => i < 3 ? 2 : 0), a).claves, ['brusco:oficial:2026-11-21T14:00:00Z'], '3 saltan de 0 a 2');
    const j = sana(); j.datos.rio.obs.push(['2026-11-22', 6.4]); j.datos.puertos = { v: 6.1, hora: '2026-11-21T14:00:00Z', est: EST };
    j.datos.pluvio.lug[1][3][6] = 260;
    const c = rv.comparar(rv.revisar(j), a);
    assert.deepStrictEqual(c.claves, ['brusco:pluvio:Charadai:2026-11-21', 'brusco:puertos:2026-11-21T14:00:00Z', 'brusco:rio:2026-11-22']);
    assert.ok(c.detalle.some(t => t.includes('65 cm de un día al otro')) && c.detalle.some(t => t.includes('39 cm en 2 h')));
    assert.strictEqual(rv.revisar(j).datos.rio.obs.length, 5, 'no se saca: puede ser real');
  });
  const ofA = conOficial('2026-11-21T08:00:00Z', 0), ofB = Object.assign(conOficial('2026-11-21T14:00:00Z', 3), { robot: { t: '2026-11-21T14:00:00Z' } });
  delete ofB.revision;
  const b1 = await correr(ofA, ofB), b2 = await correr(b1.salida, Object.assign(JSON.parse(JSON.stringify(ofB)), { robot: { t: '2026-11-21T15:00:00Z' } }));
  prueba('cambios bruscos: el robot guarda la copia igual y avisa una sola vez', () => {
    assert.ok(b1.bien); assert.strictEqual(b1.salida.datos.oficial.mun.M0, 3, 'el dato queda: puede ser real');
    assert.deepStrictEqual(b1.bruscos, ['brusco:oficial:2026-11-21T14:00:00Z']); assert.deepStrictEqual(b1.nuevas, []);
    assert.deepStrictEqual(b2.bruscos, [], 'la hora siguiente, con la misma lectura, no vuelve a avisar');
    const yml = fs.readFileSync(path.join(raiz, '.github', 'workflows', 'lluvia.yml'), 'utf8');
    assert.ok(yml.includes("if: steps.copia.outputs.brusco == 'si'") && yml.indexOf('name: Guardar en la rama datos') < yml.indexOf('steps.copia.outputs.brusco'));
  });
  // Avisos: la renovación semanal solo pide al script si cambió el identificador o pasaron 60 días (21/11/2026).
  {
    const guardado = {}, pedidos = [], dia = 864e5, antes = Object.assign({}, { ls: sitio.localStorage });
    Object.assign(sitio, { crypto: require('crypto').webcrypto, TextEncoder, Notification: { permission: 'granted' },
      localStorage: { getItem: k => guardado[k] ?? null, setItem: (k, v) => { guardado[k] = String(v) }, removeItem: k => { delete guardado[k] } } });
    let id = 'identificador-de-prueba-0001:APA91bxxxxxxxxxxxxxxxx';
    sitio.__id = () => id; sitio.__pedidos = pedidos;
    S("avToken=async()=>__id();avPedido=async q=>{__pedidos.push(q);return {ok:true}}");
    const estado = () => JSON.parse(guardado['anc-avisos']);
    assert.strictEqual(await S('avAlta(3,false,false)'), '');
    const h0 = estado().h;
    const atrasar = d => { const e = estado(); e.k -= d * dia; e.f -= d * dia; guardado['anc-avisos'] = JSON.stringify(e); };
    await S('avRenovar()'); const p1 = pedidos.length;
    atrasar(8); await S('avRenovar()'); const p2 = pedidos.length, k2 = estado().k;
    for (let i = 0; i < 7; i++) { atrasar(8); await S('avRenovar()'); }
    const p3 = pedidos.length;
    atrasar(8); id = 'identificador-nuevo-0002:APA91byyyyyyyyyyyyyyyyy'; await S('avRenovar()'); const p4 = pedidos.length;
    delete guardado['anc-avisos']; guardado['anc-avisos'] = JSON.stringify({ m: 3, a: false, t: 'm3', f: Date.now() - 8 * dia }); await S('avRenovar()'); const p5 = pedidos.length;
    sitio.localStorage = antes.ls; delete sitio.Notification;
    prueba('avisos: la renovación semanal solo pide al script si cambió el identificador o cada 60 días', () => {
      assert.strictEqual(pedidos.length && pedidos[0].accion, 'alta');
      assert.ok(/^[0-9a-f]{16}$/.test(h0), 'guarda una huella de 16 caracteres');
      assert.ok(!JSON.stringify(guardado).includes('identificador'), 'nunca el identificador');
      assert.strictEqual(p1, 1, 'antes de la semana no hace nada');
      assert.strictEqual(p2, 1, 'a la semana, con el mismo identificador, no pide'); assert.ok(Date.now() - k2 < 1e4, 'anota que ya miró');
      assert.strictEqual(p3, 2, 'a los 60 días confirma una vez');
      assert.strictEqual(p4, 3, 'si cambió el identificador, pide'); assert.notStrictEqual(estado().h, h0);
      assert.strictEqual(p5, 4, 'una anotación de antes (sin huella) confirma una vez');
    });
  }
  // Fuentes sin renovar (21/11/2026; desde el 3/12/2026, 24 horas cualquier día): un correo cuando aparece una nueva en la lista.
  {
    const ahora = Date.parse('2026-11-23T12:00:00Z'), hace = h => new Date(ahora - h * 36e5).toISOString();
    const copia = (hOficial, extra) => ({ robot: { t: hace(0) }, datos: Object.assign({ oficial: { t: hace(hOficial), mun: {} }, rio: { t: hace(0.2), obs: [] },
      localidades: { t: hace(0.2), dia: '2026-11-20', loc: [] }, lluvia: { t: hace(200) }, errores: { oficial: 'Address unavailable: (dirección)' } }, extra || {}) });
    prueba('fuentes sin renovar: avisa pasadas 24 horas sin una lectura buena, cualquier día, una sola vez', () => {
      assert.strictEqual(rv.VIEJA_H, 24); assert.strictEqual(rv.habil, undefined, 'sin horario de oficina');
      const domingo = Date.parse('2026-11-22T06:00:00Z');   // domingo 3 h en Argentina
      assert.deepStrictEqual(rv.viejas(copia(23), ahora).claves, [], '23 horas: todavía no');
      const v = rv.viejas(copia(25), ahora);
      assert.deepStrictEqual(v.claves, ['vieja:oficial'], '25 horas: avisa (la lluvia prevista no cuenta: la trae el robot de la lluvia)');
      assert.deepStrictEqual(rv.viejas(copia(55), domingo).claves, ['vieja:oficial'], 'también un domingo de madrugada (25 horas a esa hora)');
      assert.deepStrictEqual(rv.viejas(copia(1), ahora, { revision: { viejas: v } }).claves, [], 'si se arregló, sale de la lista');
      assert.ok(v.detalle[0].includes('25 h') && v.detalle[0].includes('Address unavailable') && !/https?:/.test(v.detalle[0]));
      assert.deepStrictEqual(rv.viejas(copia(1), ahora).claves, [], 'el informe de las localidades es del viernes, pero se leyó bien: no avisa');
      const a1 = copia(25); a1.revision = { viejas: v };
      const b1 = copia(26); b1.revision = { viejas: rv.viejas(b1, ahora + 36e5, a1) };
      assert.deepStrictEqual(rv.nuevas(b1, a1, 'viejas'), [], 'la hora siguiente no vuelve a avisar');
      assert.deepStrictEqual(rv.nuevas(a1, { revision: { viejas: { claves: [] } } }, 'viejas'), ['vieja:oficial']);
      const yml = fs.readFileSync(path.join(raiz, '.github', 'workflows', 'lluvia.yml'), 'utf8');
      assert.ok(yml.includes("if: steps.copia.outputs.vieja == 'si'") && yml.indexOf('name: Guardar en la rama datos') < yml.indexOf('steps.copia.outputs.vieja'));
      assert.ok(fs.readFileSync(path.join(raiz, 'robot', 'servidor.js'), 'utf8').includes("'vieja=si"));
    });
  }
  prueba('límite de pedidos: una regla en netlify.toml, generosa y por conexión', () => {
    const toml = fs.readFileSync(path.join(raiz, 'netlify.toml'), 'utf8').replace(/\r/g, '');
    const m = /\[\[redirects\]\]\n  from = "\/\*"\n  to = "\/:splat"\n  \[redirects\.rate_limit\]\n    window_limit = (\d+)\n    window_size = (\d+)\n    aggregate_by = \["ip", "domain"\]/.exec(toml);
    assert.ok(m, 'la regla está y cuenta por conexión (no por dominio solo: eso es de Enterprise)');
    assert.ok(+m[1] >= 100 && +m[2] === 60, 'al menos 100 pedidos por minuto: muchos clientes de celular salen por la misma conexión');
    assert.ok((toml.match(/\[redirects\.rate_limit\]/g) || []).length <= 2, 'el plan gratuito permite 2 reglas');
    assert.ok(!fs.existsSync(path.join(raiz, '_redirects')), 'los límites no se pueden poner en _redirects');
  });
  prueba('tareas de GitHub: herramientas fijadas por huella y en versiones que corren con Node 24', () => {
    for (const f of ['lluvia.yml', 'pruebas.yml']) {
      const y = fs.readFileSync(path.join(raiz, '.github', 'workflows', f), 'utf8');
      const usos = [...y.matchAll(/uses: ([\w.-]+\/[\w.-]+)@(\S+)(?: # v(\d+)\S*)?/g)];
      assert.ok(usos.length >= 2, f + ': usa checkout y setup-node');
      for (const [, n, ref, v] of usos) {
        assert.ok(/^[0-9a-f]{40}$/.test(ref), f + ': ' + n + ' fijada por huella');
        assert.ok(Number(v) >= 5, f + ': ' + n + ' en la versión 5 o más nueva (corren con Node 24)');
      }
    }
  });

  // Script: lanza el robot después de guardar y no publica el texto de error de GitHub
  const orden = [], guardado = () => JSON.parse(vm.runInContext('leerGuardado()', gs));
  props.GITHUB_TOKEN = 'clave-de-prueba';
  gs.UrlFetchApp = { fetch: () => ({ getResponseCode: () => 401, getContentText: () => '{"message":"Bad credentials","detalle":"texto largo de GitHub"}' }) };
  const avisos = []; gs.console = { warn: m => avisos.push(m), log() {}, error() {} };
  const malo = vm.runInContext('lanzarRobot()', gs);
  const orig = { juntar: gs.juntar, lanzarRobot: gs.lanzarRobot, avisarLluvia: gs.avisarLluvia };
  gs.Utilities = { formatDate: () => '2026-10-14' };
  vm.runInContext(`juntar=function(){return {datos:{fuente:'prueba',robot:{t:'viejo',estado:'bien'}},falla:null}};
    lanzarRobot=function(){__orden.push('robot:'+JSON.parse(leerGuardado()).robot.t);return 'GitHub respondió 401'};
    avisarLluvia=function(){__orden.push('aviso')}`, Object.assign(gs, { __orden: orden }));
  vm.runInContext(`guardar(JSON.stringify({robot:{t:'antes',estado:'bien'}}))`, gs);
  vm.runInContext('actualizar()', gs);
  const final = guardado();
  Object.assign(gs, orig); gs.console = console; delete props.GITHUB_TOKEN;
  prueba('script: lanza el robot después de guardar y no publica el texto de error de GitHub', () => {
    assert.strictEqual(malo, 'GitHub respondió 401');
    assert.ok(avisos.some(a => a.includes('Bad credentials')), 'el detalle queda en el registro');
    assert.ok(orden[0].startsWith('robot:') && orden[0] !== 'robot:antes', 'cuando se lanza el robot ya está guardado lo nuevo');
    assert.strictEqual(orden[1], 'aviso');
    assert.strictEqual(final.robot.estado, 'GitHub respondió 401');
    assert.ok(!JSON.stringify(final).includes('Bad credentials'));
  });

  prueba('regla del navegador (CSP): la huella del código está al día y cubre todas las fuentes que usa la página', () => {
    const toml = fs.readFileSync(path.join(raiz, 'netlify.toml'), 'utf8'), csp = (/Content-Security-Policy = "([^"]+)"/.exec(toml) || [])[1];
    assert.ok(csp, 'falta la regla en netlify.toml');
    const h = require('../herramientas/csp.js').huella(html), regla = n => (new RegExp('(?:^|; )' + n + ' ([^;]+)').exec(csp) || [])[1] || '';
    assert.strictEqual(regla('script-src'), "'self' " + h, 'la huella quedó vieja: correr  node herramientas/csp.js (\'self\': la biblioteca de Firebase de los avisos)');
    assert.ok(/default-src 'none'/.test(csp) && /object-src 'none'/.test(csp) && /base-uri 'none'/.test(csp));
    assert.strictEqual(regla('frame-ancestors'), "'self' https://gobiernoabierto.chaco.gob.ar", 'solo el portal de Gobierno Abierto puede mostrar el sitio en su página');
    assert.ok(!/X-Frame-Options *=/.test(toml), 'X-Frame-Options no deja nombrar al portal: no tiene que estar');
    assert.strictEqual(regla('font-src'), "'self'", 'la letra se sirve desde el propio sitio');
    for (const l of ['kanit-700.woff2', 'manrope-wght.woff2']) assert.ok(fs.existsSync(path.join(raiz, 'fuentes', l)) && html.includes('url(fuentes/' + l + ')'), 'falta la letra ' + l);
    assert.ok(codigo.includes("PORTAL='https://gobiernoabierto.chaco.gob.ar'") && !/postMessage\([^)]*'\*'/.test(codigo), 'los avisos al portal van solo al portal');
    assert.ok(codigo.includes("e.origin===PORTAL&&e.source===window.parent&&d&&(d.tipo==='rios-y-clima:hola'||d.channel===CANAL&&d.type==='request-height'))enviar(true)"), 'si el portal pregunta (su código arrancó tarde), le vuelve a mandar el alto; solo al portal');
    assert.ok(codigo.includes("CANAL='ga-panel-alertas-chaco-v1'") && codigo.includes("{channel:CANAL,type:'height',height:a},PORTAL") && codigo.includes("{channel:CANAL,type:'scroll-to',y},PORTAL"), 'habla también el segundo canal del portal: alto y saltos, solo al portal');
    assert.ok(!/\son[a-z]+=["']/i.test(html) && !html.includes('javascript:'), 'sin código suelto en el HTML (la regla no lo dejaría correr)');
    const hosts = [...new Set([...codigo.matchAll(/'(https:\/\/[a-z0-9.-]+)\//g)].map(m => m[1]))].filter(u => !/smn\.gob\.ar|concejovilelas|goatcounter|wa\.me|panel-alertas-chaco/.test(u));   // smn, concejovilelas, wa.me y la dirección del sitio (para compartir) son enlaces; el contador va por img-src (su propia prueba)
    for (const u of hosts) assert.ok(regla('connect-src').split(' ').includes(u), u + ' falta en connect-src');
    assert.ok(regla('connect-src').includes('https://script.googleusercontent.com'), 'el script de Google redirige ahí');
    assert.ok(/Permissions-Policy = "camera=\(\), microphone=\(\), geolocation=\(\)/.test(toml));
  });
  prueba('qué hacer: lo que rige hoy lleva a su tarjeta, el río nunca dice "alerta naranja" y sin informe al día no dice que no hay alertas', () => {
    // cada fenómeno del SMN y cada botón tiene su tarjeta, con las recomendaciones adentro
    const tarj = [...html.matchAll(/<details id="h-(\w+)" data-h="\1" name="hacer">/g)].map(m => m[1]);
    assert.deepStrictEqual(tarj, ['torm', 'viento', 'lluvia', 'rio', 'baja', 'calor', 'frio', 'niebla', 'mochila']);
    for (const t of Object.values(S('HACER_EV'))) assert.ok(tarj.includes(t), t + ' sin tarjeta');
    for (const ev of Object.keys(S('SMN_EV'))) assert.ok(S('HACER_EV')[ev], 'el fenómeno ' + ev + ' del SMN no tiene qué hacer');
    for (const m of html.matchAll(/data-h="(\w+)"/g)) assert.ok(tarj.includes(m[1]), m[1]);
    assert.strictEqual((html.match(/<input type="checkbox" value="\w+">/g) || []).length, 12, 'mochila con 12 cosas');
    for (const n of ['911', '100', '107', '+543624448000', '08007777589']) assert.ok(html.includes('href="tel:' + n + '"'), n);
    assert.ok(html.includes('<a href="https://wa.me/5493644377044" target="_blank" rel="noopener" class="hDc hWa"><b>SECHEEP por WhatsApp</b>'), 'botón de WhatsApp de SECHEEP (canal oficial, secheep.gob.ar)');
    // escenario: alerta naranja por tormentas con granizo mañana en un municipio, calor amarillo hoy en toda la provincia, Paraná en naranja
    const hoy = S('hoy'), man = S('masDias(hoy,1)'), T = S('GEO.mun.length');
    const areas = Array.from({ length: T }, (_, i) => 'a' + i), alertas = {};
    areas.forEach(a => { alertas[a] = [[hoy, 101, 3, 3, 3, 3, 0]] });
    alertas.a0.push([man, 41, 0, 0, 4, 4, 1]);
    S('horaAR=()=>0;riesgoParaguay=()=>({c:"verde"});riesgoRio=()=>({c:"naranja"})');
    S('SMN=' + JSON.stringify({ emitido: new Date().toISOString(), capturado: new Date().toISOString(), fechas: [hoy, man], areas, alertas, leidas: 5 }));
    let H = S('hacerHoy()');
    assert.strictEqual(H.smn, 'ok');
    assert.strictEqual(JSON.stringify(H.filas.map(f => [f.t, f.niv])), '[["torm",4],["rio",4],["calor",3]]');
    // renglón corto (20/10): el fenómeno y el día; el color, el granizo y los municipios ya están en la sección del SMN
    assert.strictEqual(H.filas[0].txt, '<b>Tormentas</b>, mañana');
    assert.strictEqual(H.marcas.get('torm').et, 'Alerta naranja', 'la tarjeta sigue diciendo el color');
    assert.ok(H.filas[1].txt.includes('naranja según el pronóstico del INA') && !/alerta naranja/i.test(H.filas[1].txt), 'el río no es una alerta del SMN');
    assert.strictEqual(H.filas[2].txt, '<b>Calor extremo</b>, hoy');
    assert.ok(H.marcas.get('viento'), 'con granizo también se marca la tarjeta del viento');
    // el Paraná fuera del verde tranquiliza a quien vive dentro de las defensas en la franja del río, el semáforo y su tarjeta;
    // desde el 20/10 no se repite en "Ahora en el Chaco" (Mariano)
    const hh = {}; elementos.hHoy = hh; S('pintarHacer()'); delete elementos.hHoy;
    // ninguna tarjeta de "¿Qué está pasando?" se abre sola (Mariano, 19/10): solo con el botón "Qué hacer" o tocándola
    assert.ok(!/\.open\s*=\s*true/.test(S('pintarHacer.toString()')), 'pintarHacer no abre tarjetas');
    assert.ok(!hh.innerHTML.includes(S('DEFENSAS')) && hh.innerHTML.includes('Río Paraná'), '"Ahora en el Chaco" no repite la frase de las defensas');
    // los renglones van uno al lado del otro si entran (computadora) y uno debajo del otro en el celular (20/10)
    assert.ok(/\.hHoy ul\{[^}]*display:flex;flex-wrap:wrap/.test(html) && /\.hHoy li\{flex:1 1 340px/.test(html), 'renglones de "Ahora en el Chaco" en fila cuando hay lugar');
    assert.ok(S('DEFENSAS').includes('avisos oficiales') && !S('DEFENSAS').includes('no hace falta') && S('DEFENSAS_CORTA').includes('avisos oficiales'), 'la frase dice que el agua del río queda afuera de las defensas y que valen los avisos oficiales');
    assert.ok(/<details id="h-rio"[\s\S]*?dentro de las defensas, el agua del río queda afuera/.test(html) && !/no hace falta hacer nada/.test(html));
    assert.ok(!/se conecta a Google, GitHub, el INA, Open-Meteo/.test(html), 'privacidad al día');
    // sin alertas y con el informe al día: "no hay"; con el informe viejo o vacío del canal: no se puede confirmar
    S('riesgoRio=()=>({c:"verde"});SMN.alertas={};SMN.areas.forEach(a=>{SMN.alertas[a]=[]})');
    H = S('hacerHoy()'); assert.strictEqual(H.filas.length, 0); assert.strictEqual(H.smn, 'ok');
    S('SMN.leidas=0'); assert.strictEqual(S('hacerHoy()').smn, 'duda');
    S('SMN.leidas=5;SMN.capturado=new Date(Date.now()-4*36e5).toISOString()'); assert.strictEqual(S('hacerHoy()').smn, 'duda');
  });
  prueba('cartel de datos viejos: corto, y sin cartel recién pasada la medianoche', () => {
    const b = { hidden: true, innerHTML: '' }; elementos.bannerCaptura = b;
    const antes = S('({l:D.lluvia,r:D.rio,listo:LISTO})');
    const con = (h, extra) => { S(`LISTO=true;delete D.rio;D.lluvia={datos:{},vivo:false,robot:true,t:new Date(Date.now()-${h}*36e5)${extra || ''}};pintarBanner()`); return b; };
    try {
      assert.ok(con(0.7, ',cambioDia:true').hidden, 'a las 00:30 con la copia de las 23:52 no hay cartel');
      con(3); assert.ok(!b.hidden && b.innerHTML.startsWith('<b>Datos del ') && b.innerHTML.endsWith('Todavía no llegaron más nuevos.'));
      con(40); assert.ok(b.innerHTML.startsWith('<b>Atención: estos datos no son de hoy</b>') && b.innerHTML.includes('No se usan para el color del semáforo.'));
      assert.ok(b.innerHTML.length < 130, 'frase corta');
    } finally { delete elementos.bannerCaptura; vm.runInContext('D.lluvia=__a.l;D.rio=__a.r;LISTO=__a.listo', Object.assign(sitio, { __a: antes })); delete sitio.__a; }
  });
  // Botón Compartir (con navegador simulado): se prueba primero y después se revisa el resultado.
  let errComp = null;
  {
    const ev = {}, evCop = {}, caja = { hidden: true }, atr = {};
    const btn = { hidden: true, addEventListener: (t, f) => { ev[t] = f }, setAttribute: (k, v) => { atr[k] = v } };
    const opc = { hidden: true }, wa = {}, cop = { addEventListener: (t, f) => { evCop[t] = f } }, aviso = { textContent: '' };
    Object.assign(elementos, { instalar: caja, btnCompartir: btn, compOpc: opc, compWa: wa, compCopiar: cop, compAviso: aviso });
    const antesMM = sitio.matchMedia;
    await (async () => {
      // computadora: sin menú del teléfono, el botón muestra WhatsApp y copiar enlace
      let copiado = null;
      sitio.navigator = { clipboard: { writeText: async t => { copiado = t } } };
      S('compartirSitio()');
      assert.ok(!btn.hidden && !caja.hidden, 'el botón se ve');
      assert.ok(wa.href.startsWith('https://wa.me/?text=') && decodeURIComponent(wa.href.split('text=')[1]).endsWith(' https://gobiernoabierto.chaco.gob.ar/rios-y-clima/'), 'WhatsApp con la frase y la dirección');
      await ev.click(); assert.ok(!opc.hidden && atr['aria-expanded'] === 'true', 'aparecen las opciones');
      await evCop.click(); assert.strictEqual(copiado, 'https://gobiernoabierto.chaco.gob.ar/rios-y-clima/'); assert.ok(aviso.textContent.startsWith('Enlace copiado'));
      await ev.click(); assert.ok(opc.hidden && aviso.textContent === '', 'se cierran');
      // celular: abre el menú de compartir del teléfono y no muestra las opciones
      let compartido = null; opc.hidden = true;
      sitio.navigator = { share: async d => { compartido = d } }; sitio.matchMedia = q => ({ matches: /coarse/.test(q) });
      S('compartirSitio()'); await ev.click();
      assert.ok(compartido && compartido.url === 'https://gobiernoabierto.chaco.gob.ar/rios-y-clima/' && compartido.title === 'Ríos y Clima del Chaco', 'menú del teléfono con la dirección');
      assert.ok(opc.hidden, 'sin opciones extra');
      // si la persona cierra el menú del teléfono, no pasa nada más
      sitio.navigator = { share: async () => { const e = new Error('cancelado'); e.name = 'AbortError'; throw e } };
      S('compartirSitio()'); await ev.click(); assert.ok(opc.hidden);
    })().catch(e => { errComp = e });
    sitio.matchMedia = antesMM; delete sitio.navigator;
    for (const k of ['instalar', 'btnCompartir', 'compOpc', 'compWa', 'compCopiar', 'compAviso']) delete elementos[k];
  }
  prueba('compartir: menú del teléfono en el celular, WhatsApp o copiar en la computadora, y la imagen nueva para las redes', () => {
    assert.ok(html.includes('compartir.png?v=7'), 'la imagen nueva lleva otro número para que las redes no muestren la vieja');
    const b = fs.readFileSync(path.join(raiz, 'compartir.png'));
    assert.strictEqual(b.readUInt32BE(16) + 'x' + b.readUInt32BE(20), '1200x630', 'tamaño que piden WhatsApp y Facebook');
    assert.ok(fs.existsSync(path.join(raiz, 'herramientas', 'compartir.py')), 'el guion que dibuja la imagen');
    assert.ok(/id="btnCompartir"[^>]*hidden/.test(html), 'empieza oculto: aparece cuando corre el código');
    if (errComp) throw errComp;
  });
  prueba('El Niño: la consulta a la NASA espera a que termine de cargar la página, para que no quede "cargando"', () => {
    const f = html.slice(html.indexOf('function iniciarPacifico'), html.indexOf('function pintarBanner'));
    assert.ok(/readyState==='complete'/.test(f) && /addEventListener\('load'/.test(f) && /\.then\(\(\)=>fetch\(PAC_COPIA/.test(f), 'la copia (y si falta, la NASA) se piden después del evento de carga');
    assert.ok(!/const dia=buscarDiaPac\(\)/.test(f) && !/const dia=fetch/.test(f), 'no se pide antes de que cargue');
  });
  prueba('El Niño: la página usa la imagen que guarda el robot y, si falta o es vieja, la de la NASA', () => {
    const ahora = Date.parse('2026-10-19T15:00:00Z'), c = j => S(`pacCopia(${JSON.stringify(j)},${ahora})`);
    assert.strictEqual(c({ dia: '2026-10-17', img: 'pacifico.jpg' }), '2026-10-17');
    assert.strictEqual(c({ dia: '2026-10-01', img: 'pacifico.jpg' }), '2026-10-01', 'con 18 días todavía sirve');
    assert.strictEqual(c({ dia: '2026-09-25', img: 'pacifico.jpg' }), null, 'con más de 21 días el robot se detuvo: se va a la NASA');
    assert.strictEqual(c({ dia: '2026-10-17', img: 'otra.jpg' }), null);
    assert.strictEqual(c({ dia: 'ayer', img: 'pacifico.jpg' }), null);
    assert.strictEqual(c(null), null);
    const f = html.slice(html.indexOf('function mostrarPac'), html.indexOf('function iniciarPacifico'));
    assert.ok(/DATOS_URL\+'pacifico\.jpg\?d='\+d/.test(f), 'la imagen guardada lleva la fecha, para no ver una vieja');
    assert.ok(/if\(copia\)buscarDiaPac\(\)/.test(f), 'si la copia no carga, se busca en la NASA');
    const toml = fs.readFileSync(path.join(raiz, 'netlify.toml'), 'utf8');
    assert.ok(/img-src [^;]*https:\/\/raw\.githubusercontent\.com/.test(toml), 'la regla del navegador deja mostrar imágenes de la rama datos');
    const yml = fs.readFileSync(path.join(raiz, '.github', 'workflows', 'lluvia.yml'), 'utf8');
    assert.ok(yml.includes('node robot/pacifico.js pacifico-anterior salida') && yml.includes('git add pacifico.json pacifico.jpg'), 'el robot corre y guarda los dos archivos');
  });
  prueba('sin la sección de Lluvias (13/11/2026): ni sección, ni menú, ni recuadro en la portada; Paraguay y Bermejo a lo ancho', () => {
    assert.ok(!html.includes('t-lluvia') && !html.includes('id="lluvia"') && !/function (pintarLluvia|grafLluvia|pintarGrafLluvia|lluviaAtraso|pLluvia)\(/.test(html), 'no queda nada de la sección');
    assert.ok(html.includes('.portada>a.pT:last-of-type:nth-of-type(3n+1){grid-column:1/-1}') && html.includes('.portada>a.pT:last-of-type:nth-of-type(3n+2){grid-column:span 2}'), 'en la portada, el último recuadro llena el renglón');
    assert.ok(html.includes("+[pLoc,pModo,...l,pSmn,") && html.includes('.portada>.pT.pLoc,.pLocFila>.pT.pLoc{grid-column:1/-1;') && html.includes("verde:'Sin alerta',amarillo:'Alerta amarilla',naranja:'Alerta naranja',rojo:'Alerta roja'") && html.includes('<b class="pLocNom">¿Dónde vivís?</b>'), 'tu localidad va primero, a lo ancho, con el nivel en palabras (13/11/2026)');
    assert.ok(/aria-labelledby="t-otros" class="plegable" data-cerrada data-ancha/.test(html), 'Paraguay y Bermejo va sola a lo ancho');
    assert.ok(html.includes("if(!LISTO||modoEf()==='calc')return '';") && html.includes('data-pmodo="') && html.includes("bm=document.querySelector('.modo [data-modo=\"'+m+'\"]');if(bm&&MODO!==m)bm.click();"), 'portada: botón Monitoreo / Servicio Meteorológico que usa el del mapa (13/11/2026)');
    const c = html.slice(html.indexOf('function acomodarPlegables'), html.indexOf('const alAbrir'));
    assert.ok(c.includes("else if(s.hasAttribute('data-ancha')){par=false;solo=true}"), 'la de data-ancha no hace pareja');
    assert.ok(S("typeof resumenLluvia==='function'&&typeof lluviaVieja==='function'"), 'la lluvia sigue para la tarjeta y la portada');
  });
  prueba('riesgo por localidad: "Ver en el mapa" y "Ver el río" son píldoras como los nombres de "En verde"', () => {
    assert.ok(html.includes('.vermapa{grid-column:2;justify-self:start;margin-top:4px;display:inline-flex;align-items:center;gap:6px;min-height:40px;') && html.includes('border-radius:999px;border:1.5px solid currentColor;background:var(--card);color:var(--ink);text-decoration:none'), 'con borde, fondo y sin subrayado');
    assert.ok(html.includes('<span class="vmIco" aria-hidden="true">📍</span>Ver en el mapa</button>') && html.includes('href="#t-rio"><span class="vmIco" aria-hidden="true">🌊</span>Ver el río</a>') && html.includes('href="#t-otros"><span class="vmIco" aria-hidden="true">🏞️</span>Ver el río</a>'), 'con ícono, que el lector de pantalla no lee');
  });
  prueba('tarjeta: lluvia medida en el pluviómetro del municipio (13/11/2026)', () => {
    const idx = n => S(`GEO.mun.findIndex(m=>m[0]===${JSON.stringify(n)})`);
    S(`D.pluvio={datos:{dias:['2026-11-07','2026-11-08','2026-11-09','2026-11-10','2026-11-11','2026-11-12','2026-11-13'],ult:'2026-11-12',
      lug:[['Villa Berthet',-27.29,-60.41,[0,0,0,0,0,25,0]],['Resistencia',-27.45,-58.98,[0,0,0,0,0,0,0]],['Barranqueras',-27.48,-58.93,[0,0,3.4,0,0,0,0]]]},vivo:true,t:new Date()}`);
    assert.ok(S(`FORMA.pluvio(D.pluvio.datos)`), 'la forma vale');
    assert.strictEqual(S(`pluvioTxt(${idx('Villa Berthet')})`), '<p><b>Lluvia medida</b> en el pluviómetro de Villa Berthet: 25 mm en los últimos 7 días (25 mm el 12/11).</p>');
    assert.strictEqual(S(`pluvioTxt(${idx('Resistencia')})`), '<p><b>Lluvia medida</b> en el pluviómetro de Resistencia: sin lluvia registrada en los últimos 7 días.</p>');
    assert.ok(S(`pluvioTxt(${idx('Barranqueras')})`).includes('3 mm en los últimos 7 días (3 mm el 9/11)'));
    assert.strictEqual(S(`pluvioTxt(${idx('Taco Pozo')})`), '', 'sin pluviómetro: nada (queda la estimación y la estación)');
    assert.ok(S(`lluviaTxt(${idx('Resistencia')},{})`).includes('pluviómetro de Resistencia'), 'lo medido reemplaza a la estimación');
    S(`D.pluvio.t=new Date(Date.now()-50*36e5)`);
    assert.strictEqual(S(`pluvioDe(${idx('Resistencia')})`), null, 'con más de 2 días sin renovar no se usa');
    S(`delete D.pluvio`);
    assert.ok(codigo.includes("+(pluvioDe(i)?'':medidaInfo(i))+fuenteTxt(i,k)+'</div>'"), 'con pluviómetro, sin la estación automática');
    assert.ok(!/Estudios Básicos|CEDEI/i.test(html), 'sin el nombre de quien carga los datos');
  });
  prueba('al volver a la app o a la pestaña: más de 6 horas guardada o día nuevo, se abre entera; más de 10 minutos, renueva los datos', () => {
    const c = html.slice(html.indexOf('function alVolver(){'), html.indexOf("addEventListener('pageshow'"));
    assert.ok(c.includes('if(document.hidden){OCULTA=OCULTA||Date.now();return}') && c.includes('(t&&Date.now()-t>6*36e5)||diaAR(new Date())!==DIA_ABIERTA)){location.reload();return}'), 'recarga entera después de 6 horas o al cambiar el día');
    assert.ok(c.includes('if(!EMB&&') && c.includes('if(Date.now()-ULT>10*60e3)renovar();'), 'en el portal no recarga; con más de 10 minutos renueva los datos');
    assert.ok(html.includes("document.addEventListener('visibilitychange',alVolver);") && html.includes("addEventListener('pageshow',e=>{if(e.persisted){OCULTA=OCULTA||ULT;alVolver()}});"), 'también al volver con el botón Atrás');
  });
  prueba('tu localidad: la última elegida en el mapa queda solo en el navegador y aparece arriba al volver', () => {
    assert.ok(html.includes('<div class="miLoc" id="miLoc" role="region" aria-label="Tu localidad" hidden></div>\n\n  <nav class="indice" id="indice"'), 'el renglón va arriba del índice y empieza oculto');
    assert.ok(html.includes('.miLoc[hidden]{display:none}') && html.includes('@media print{.miLoc{display:none!important}}'), 'oculto de verdad y nunca al imprimir');
    const g = S(`(()=>{const a=localStorage.getItem,b=localStorage.setItem;let v=null;localStorage.setItem=(k,x)=>{if(k==='anc-mi-localidad')v=x};localStorage.getItem=k=>k==='anc-mi-localidad'?v:null;
      const r=[miLocGuardada()];guardarMiLoc(GEO.mun.findIndex(m=>m[0]==='Barranqueras'));r.push(v,GEO.mun[miLocGuardada()][0]);v='Un pueblo que no existe';r.push(miLocGuardada());
      localStorage.getItem=()=>{throw new Error('bloqueado')};r.push(miLocGuardada());localStorage.getItem=a;localStorage.setItem=b;return JSON.stringify(r)})()`);
    assert.strictEqual(g, '[-1,"Barranqueras","Barranqueras",-1,-1]', 'guarda el nombre; un nombre raro o el navegador bloqueado no rompen nada');
    const el = codigo.slice(codigo.indexOf('function elegir(i,enf){'), codigo.indexOf('function pintarInfo(){'));
    assert.ok(el && !el.includes('guardarMiLoc'), 'tocar el mapa o buscar un municipio no cambia tu localidad (12/11/2026)');
    assert.ok(codigo.includes("function hacerMiLoc(i){guardarMiLoc(i);if(miLocGuardada()!==i)return;seguro(pintarMiLoc);seguro(pintarPortada);pintarInfo()}"), 'se elige a propósito: aparece el renglón y cambia la portada');
    assert.ok(codigo.includes("+(M.detAb?'Leer menos':'Seguir leyendo')+'</button>'+miLocInfo(i);") && codigo.includes("data-mimia>📍 Que sea mi localidad</button>") && codigo.includes("📍 Es tu localidad") && codigo.includes("if(e.target.closest('[data-mimia]')&&M.sel>=0){hacerMiLoc(M.sel);"), 'botón en la tarjeta del municipio');
    assert.ok(codigo.includes("function miLocInfo(i){if(EMB)return '';"), 'no en el portal');
    const sv = S(`(()=>{const a=localStorage.getItem,b=localStorage.setItem;let v=null;localStorage.setItem=(k,x)=>{if(k==='anc-mi-localidad')v=x};localStorage.getItem=k=>k==='anc-mi-localidad'?v:null;
      const r=[];try{elegir(GEO.mun.findIndex(m=>m[0]==='Charata'),true)}catch(e){}r.push(v);v='Barranqueras';r.push(miLocInfo(GEO.mun.findIndex(m=>m[0]==='Barranqueras')).includes('Es tu localidad'),miLocInfo(GEO.mun.findIndex(m=>m[0]==='Charata')).includes('data-mimia'));
      localStorage.getItem=a;localStorage.setItem=b;return JSON.stringify(r)})()`);
    assert.strictEqual(sv, '[null,true,true]', 'elegir no guarda; la tarjeta dice si es la tuya');
    assert.ok(codigo.includes("<b>¿Dónde vivís?</b> Elegí tu localidad") && codigo.includes('data-micambia>Elegir mi localidad</button>') && codigo.includes("data-micambia>Cambiar</button>") && codigo.includes("abrirLoc(i,true);"), 'sin localidad guardada, el renglón invita a elegirla; con localidad, "Cambiar" (13/11/2026)');
    assert.ok(codigo.includes("if(g<0)return '<button type=\"button\" class=\"pT pLoc pElegir\" data-ploc=\"'+i+'\" data-pelegir>'") && html.includes('.dLoc.elegir .dLocInicio{display:none}') && codigo.includes("sin?'Elegí tu localidad':'Cambiar tu localidad'"), 'en la portada, "Tu localidad · Elegir" abre directo la lista');
    assert.ok(!/MILOC[^_]/.test(codigo), 'el renglón ya no se esconde en la visita sin localidad');
    assert.ok(codigo.includes("data-pver>") && codigo.includes("data-pcambiar>") && codigo.includes("if(b.hasAttribute('data-pver')){elegir(i,true);marcarSalto();verSec($('mInfo')||$('t-mapa'));return}") && html.includes('.pLocFila{grid-column:1/-1;display:flex'), 'en el celular, tu localidad en dos botones: el grande va a su tarjeta y "Cambiar" abre la lista (13/11/2026)');
    assert.ok(codigo.includes("+(av?av+'</span>':'')+'</div>';") && codigo.includes("if(!avPuede()||!dl||typeof dl.showModal!=='function')return '';") && codigo.includes("data-pav>") && codigo.includes("const lista=b.hasAttribute('data-pelegir')||b.hasAttribute('data-pcambiar');") && html.includes('.pLocLado{flex:none;width:84px;'), 'en la portada, "🔔 Avisarme" a la vista, debajo de "Cambiar", solo donde se pueden pedir; "Cambiar" va directo a la lista (30/11/2026)');
    assert.ok(codigo.includes('const LOC_MANANA_H=20;') && codigo.includes('const man=a0>=0&&horaAR()>=LOC_MANANA_H&&mm&&mm[a0+1]!=null,a=man?a0+1:a0;') && codigo.includes("dato=(man?'Mañana: ':'')+"), 'tu localidad en la portada: desde las 20 muestra la lluvia de mañana con "Mañana:" a la vista (26/11/2026)');
    assert.ok(/function abrirLoc\(i,enLista\)/.test(codigo) && !/function abrirLoc\([^)]*\belegir\b/.test(codigo), 'el parámetro de abrirLoc no tapa a elegir(): si no, "Ver … en el mapa" falla (13/11/2026)');
    assert.ok(codigo.includes("elegir(i,true);marcarSalto();verSec($('t-mapa'))}") && codigo.includes("localStorage.removeItem(MILOC_K)"), 'Ver en el mapa y Olvidar');
    assert.ok(html.includes('si elegiste una localidad como tuya, cuál, para mostrártela arriba la próxima vez'), 'la privacidad lo cuenta');
  });
  prueba('teléfonos dentro del portal: los enlaces tel: se abren como ventana nueva', () => {
    const f = html.slice(html.indexOf('function telDesdePortal(){'), html.indexOf('seguro(telDesdePortal);'));
    assert.ok(f.includes('if(!EMB)return;') && f.includes(`closest('a[href^="tel:"]')`) && f.includes("a.target='_blank';a.rel='noopener'") && f.includes('},true)'), 'solo en el portal, antes del clic');
  });
  prueba('Google Play: política de privacidad propia, sin código, enlazada desde "Acerca de este sitio"', () => {
    const pv = fs.readFileSync(path.join(raiz, 'privacidad.html'), 'utf8');
    assert.ok(pv.includes('<title>Política de privacidad · Ríos y Clima del Chaco</title>') && pv.includes('<h1>Política de privacidad</h1>'), 'se llama "Política de privacidad" (lo pide Google Play)');
    assert.ok(!/<script/i.test(pv) && !/\son[a-z]+=["']/i.test(pv) && !pv.includes('javascript:'), 'sin código: no hace falta y la regla del navegador (CSP) no lo dejaría correr');
    assert.ok(!pv.includes('marianoavalos.tech@') && pv.includes('marianoavalos&#46;tech&#64;gmail&#46;com'), 'el correo no está escrito tal cual (para los robots que buscan direcciones)');
    for (const t of ['Muestra las alertas oficiales</b> del Centro de Monitoreo', 'La app no pide ubicación', 'Solo pide permiso para mostrar avisos, y solo si los pedís', 'No usa cookies', 'GoatCounter', 'Borrar datos', 'menores de 13 años', 'HTTPS', 'Última actualización', 'Ley 25.326', 'Agencia de Acceso a la Información Pública', 'El responsable del sitio y de la app es Mariano Avalos', 'se usan solo para responderte'])
      assert.ok(pv.includes(t), 'falta en la política: ' + t);
    for (const f of ['kanit-700.woff2', 'manrope-wght.woff2']) assert.ok(pv.includes('url(fuentes/' + f + ')'), 'la misma letra que el sitio');
    assert.ok(html.includes('<a href="privacidad.html" target="_blank" rel="noopener">política de privacidad</a>') && html.indexOf('href="privacidad.html"') > html.indexOf('id="t-acerca"'), 'se abre desde "Acerca de este sitio": Play pide que esté también dentro de la app');
    const acerca = html.slice(html.indexOf('id="t-acerca"'), html.indexOf('</section>', html.indexOf('id="t-acerca"')));
    assert.ok(acerca.includes('Centro de Monitoreo</a> del Gobierno del Chaco') && !acerca.includes('De quién es') && acerca.includes('<b>Hecho por</b> Mariano Avalos.') && !acerca.includes('No es un sitio oficial'), '"Acerca" nombra las fuentes de hoy y solo dice quién lo hizo (20/11/2026)');
  });
  prueba('Google Play: la app se reconoce, no ofrece instalar y cuenta aparte ("/desde-play"); la visita se cuenta al terminar de cargar', () => {
    const pedidos = [], antes = sitio.location, antesAdd = sitio.addEventListener, ev = {};
    Object.assign(sitio, { location: { protocol: 'https:', hash: '' }, URLSearchParams, URL, Image: class { set src(u) { pedidos.push(new URL(u)) } } });
    const caja = { hidden: true }, btn = { hidden: true, setAttribute() {}, addEventListener() {} }, ios = { hidden: true };
    Object.assign(elementos, { instalar: caja, btnInstalar: btn, instIos: ios });
    sitio.addEventListener = (t, f) => { ev[t] = f };
    try {
      sitio.document.referrer = 'android-app://io.github.ejemplo.app/';
      assert.strictEqual(S('desdePlay()'), true);
      S('contarVisita()'); assert.strictEqual(pedidos[0].searchParams.get('p'), '/desde-play');
      S('instalarApp()'); assert.ok(!ev.beforeinstallprompt && caja.hidden && btn.hidden, 'en la app de Play no se ofrece instalar');
      sitio.document.referrer = 'https://www.google.com/';
      assert.strictEqual(S('desdePlay()'), false);
      S('contarVisita()'); assert.strictEqual(pedidos[1].searchParams.get('p'), '/');
    } finally {
      sitio.addEventListener = antesAdd; sitio.location = antes; for (const k of ['URLSearchParams', 'URL', 'Image']) delete sitio[k];
      delete sitio.document.referrer; delete elementos.instalar; delete elementos.btnInstalar; delete elementos.instIos;
    }
    assert.ok(html.includes("if(document.readyState==='complete')seguro(contarVisita);else addEventListener('load',()=>seguro(contarVisita),{once:true});"), 'la imagen del contador ya no demora el fin de la carga');
  });
  prueba('Google Play: archivo assetlinks (cuando exista la app) con la forma que pide Android', () => {
    const al = require('../herramientas/assetlinks.js'), h = 'ab'.repeat(32);   // huella de ejemplo, en minúsculas y sin ":"
    const j = al.armar('io.github.ejemplo.app', [h, h]);
    assert.deepStrictEqual(j[0].target.sha256_cert_fingerprints, ['AB:'.repeat(31) + 'AB'], 'mayúsculas, con ":" y sin repetir');
    assert.deepStrictEqual(j[0].relation, ['delegate_permission/common.handle_all_urls']);
    assert.strictEqual(al.revisar(j), '');
    assert.throws(() => al.armar('sinpuntos', [h]), /paquete/);
    assert.throws(() => al.armar('io.github.ejemplo.app', ['12:34']), /huella/);
    const f = path.join(raiz, '.well-known', 'assetlinks.json');
    if (fs.existsSync(f)) {
      const real = JSON.parse(fs.readFileSync(f, 'utf8'));
      assert.strictEqual(al.revisar(real), '', '.well-known/assetlinks.json tiene que tener la forma correcta');
      assert.strictEqual(real[0].target.package_name, 'com.marianoavalos.riosyclimachaco', 'el paquete de la app en Play (no se puede cambiar)');
      assert.strictEqual(real[0].target.sha256_cert_fingerprints.length, 2, 'las dos huellas: la clave de firma de Google y la clave de carga');
    }
  });
  prueba('carga más liviana (24/10): conexión anticipada con GitHub, fondo sin repintar y pronóstico por hora solo cuando hace falta', () => {
    assert.ok(html.includes('<link rel="preconnect" href="https://raw.githubusercontent.com" crossorigin>') && html.indexOf('rel="preconnect"') < html.indexOf('<style>'), 'la conexión con GitHub (donde están los datos) se abre mientras baja la página');
    assert.ok(!html.includes('background-attachment:fixed'), 'el fondo es un degradado de costado: sin "fixed" se ve igual y el celular no lo repinta al bajar');
    const ric = [], canc = [];
    sitio.requestIdleCallback = (f, o) => { ric.push([f, o]); return 7; }; sitio.cancelIdleCallback = id => { canc.push(id); };
    S("var __paOrig=pintarAnim,__pa=0;pintarAnim=function(){__pa++};PLEG['t-anim']={abierta:false};ANIM_ESPERA=null");
    try {
      S('pintarAnimPronto()'); assert.strictEqual(S('__pa'), 0, 'con la sección cerrada no se dibuja enseguida');
      assert.strictEqual(ric.length, 1); assert.strictEqual(ric[0][1].timeout, 4000, 'a más tardar en 4 segundos');
      S('pintarAnimPronto()'); assert.strictEqual(ric.length, 1, 'no se pide dos veces');
      ric[0][0](); assert.strictEqual(S('__pa'), 1, 'cuando el teléfono queda libre, se dibuja'); assert.strictEqual(S('ANIM_ESPERA'), null);
      S('pintarAnimPronto()'); S('pintarAnimYa()'); assert.strictEqual(S('__pa'), 2); assert.deepStrictEqual(canc, [7], 'si se abre antes, se dibuja enseguida y una sola vez');
      S("PLEG['t-anim'].abierta=true"); S('pintarAnimPronto()'); assert.strictEqual(S('__pa'), 3, 'con la sección abierta, enseguida'); assert.strictEqual(ric.length, 2);
    } finally { S("pintarAnim=__paOrig;delete PLEG['t-anim'];ANIM_ESPERA=null"); delete sitio.requestIdleCallback; delete sitio.cancelIdleCallback; }
    assert.ok(codigo.includes("alAbrir('t-anim',ab=>{if(!ab)parar();else if(ANIM_ESPERA)pintarAnimYa();") && codigo.includes('  pintarAnimPronto();\n}'), 'abrir la sección (con el botón o con un enlace) lo dibuja enseguida');
    // El pronóstico por hora se pide recién cuando la sección está por verse (a 2500 px), cuando se abre o cuando un enlace lleva a ella
    const io = [];
    sitio.IntersectionObserver = class { constructor(cb, op) { this.r = { cb, op, obs: [], off: false }; io.push(this.r); } observe(el) { this.r.obs.push(el); } disconnect() { this.r.off = true; } };
    elementos['t-anim'] = { id: 't-anim' };
    S("var __cgOrig=cargarGrilla,__cg=0;cargarGrilla=function(){__cg++};A.pedida=false;var __abOrig=AL_ABRIR['t-anim'];AL_ABRIR['t-anim']=[]");
    try {
      S('iniciarGrilla()');
      assert.strictEqual(S('__cg'), 0, 'al cargar la página no se pide');
      assert.strictEqual(io.length, 1); assert.strictEqual(io[0].op.rootMargin, '2500px 0px'); assert.strictEqual(io[0].obs[0].id, 't-anim');
      io[0].cb([{ isIntersecting: false }]); assert.strictEqual(S('__cg'), 0, 'lejos todavía: no');
      io[0].cb([{ isIntersecting: true }]); assert.strictEqual(S('__cg'), 1, 'cerca de la sección: se pide'); assert.ok(io[0].off, 'y se deja de mirar');
      S("AL_ABRIR['t-anim'].forEach(f=>f(true))"); assert.strictEqual(S('__cg'), 1, 'una sola vez');
      S("A.pedida=false;AL_ABRIR['t-anim'].forEach(f=>f(true))"); assert.strictEqual(S('__cg'), 2, 'abrir la sección también lo pide');
      // dentro del portal: con lo que avisa el portal de su pantalla (el marco no lo sabe)
      elementos['t-anim'].getBoundingClientRect = () => ({ top: 6000 });
      S("A.pedida=false;VISTA={top:-200,h:800,cab:68,fijo:false};A.cercaPortal()"); assert.strictEqual(S('__cg'), 2, 'portal: la sección todavía lejos (a 5000 px de la pantalla)');
      S("VISTA.top=-3000;A.cercaPortal()"); assert.strictEqual(S('__cg'), 3, 'portal: a menos de 2500 px de la pantalla, se pide');
    } finally { S("cargarGrilla=__cgOrig;A.pedida=false;AL_ABRIR['t-anim']=__abOrig;VISTA=null;delete A.cercaPortal"); delete sitio.IntersectionObserver; delete elementos['t-anim']; }
    assert.ok(codigo.includes('ponerFijo();revisarQuieto();if(A.cercaPortal)seguro(A.cercaPortal)});'), 'cada aviso del portal revisa si la sección está cerca');
    assert.ok(codigo.includes('cargarTodos();if(A.pedida)cargarGrilla();') && codigo.includes("if(!A.g&&A.pedida)seguro(pintarAnim,['grilla'])"), 'la renovación y el cartel de "no disponible" solo si ya se pidió');
    assert.ok(!html.includes('¿A qué hora llueve?') && !html.includes('data-hora') && !html.includes('.aHora'), 'sin el enlace "¿A qué hora llueve?" en la tarjeta (13/11/2026)');
    const toml = fs.readFileSync(path.join(raiz, 'netlify.toml'), 'utf8');
    assert.ok(/for = "\/iconos\/\*"\s+\[headers\.values\]\s+Cache-Control = "public, max-age=604800"/.test(toml) && /for = "\/icono\.svg"\s+\[headers\.values\]\s+Cache-Control = "public, max-age=604800"/.test(toml), 'los íconos se guardan una semana en el navegador');
  });
  prueba('accesibilidad (24/10): tablas que se recorren con el teclado, etiquetas de alerta que se leen al sol y títulos del semáforo sin huecos', () => {
    assert.ok(codigo.includes('<div class="tabla" tabindex="0" role="region" aria-label="Más estaciones de los ríos">') && html.includes('button:focus-visible,.tabla:focus-visible{outline'), 'las tablas anchas se pueden mover con el teclado y se ve el foco');
    const lum = h => { const v = [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255).map(c => c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4); return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]; };
    const contraste = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
    for (const n of ['amarillo', 'naranja', 'rojo']) {
      const c = (new RegExp('--' + n + '-txt:(#[0-9a-f]{6})').exec(html) || [])[1];
      assert.ok(c && contraste(c, '#ffffff') >= 4.5 && contraste(c, '#f8dedb') >= 4.5, n + ': el texto de la etiqueta se lee bien (contraste 4,5 o más)');
      assert.ok(html.includes(n === 'amarillo' ? '.smnChip.n3 small{color:var(--amarillo-txt)}' : n === 'naranja' ? '.smnChip.n4 small{color:var(--naranja-txt)}' : '.smnChip.n5 small{color:var(--rojo-txt)}'), n + ' en la etiqueta del SMN');
    }
    assert.ok(html.includes('.dia.n3 .dA{color:var(--amarillo-txt)}.dia.n4 .dA{color:var(--naranja-txt)}.dia.n5 .dA{color:var(--rojo-txt)}'), 'y en las tarjetas de los días');
    assert.ok(html.includes('.sem li>span:not(.por){text-align:left;'), 'el título de cada renglón del semáforo no se justifica (el texto sí)');
    assert.ok(html.includes('padding:5px 12px;min-height:40px;display:inline-flex;align-items:center}'), 'los nombres de "En verde", del alto de los demás botones');
    assert.ok(html.includes('@media (max-width:599px){.smnChip{flex-wrap:wrap;'), 'en el celular, la etiqueta del SMN baja "con posible granizo" y el nivel de renglón en vez de apretarlos');
  });
  prueba('celular (24/10): encabezado, índice y tarjetas más compactos, "↑ Índice" que no tapa al bajar y, al tocar un municipio, las tarjetas del clima a la vista', () => {
    // Estilos solo hasta 599 px: en la computadora no cambia nada
    const i0 = html.indexOf('@media screen and (max-width:599px){\n  .cab{'), cel = html.slice(i0, html.indexOf('</style>', i0));
    assert.ok(i0 > 0 && cel.length < 2000, 'bloque del celular');
    for (const t of ['.cab h1{font-size:1.38rem}', '.indice a{min-height:36px;', '.hSit details:not([open])>summary{display:grid;', '.hSit details:not([open]) .ico{grid-row:1/3;width:40px;height:40px;', '.cuerpo.vista{max-height:5rem}'])
      assert.ok(cel.includes(t), 'falta en el celular: ' + t);
    assert.ok(!cel.includes('details[open]'), 'las tarjetas abiertas quedan como antes');
    assert.ok(cel.indexOf('@media screen and (min-width:360px) and (max-width:599px){\n  .hSit details:not([open])>summary{display:grid;') > 0, 'las tarjetas en renglones desde 360 px (en menos no entran)');
    assert.ok(html.includes('.cuerpo.vista{max-height:7.5rem;'), 'fuera del celular, la vista previa de siempre');
    // La altura del río en la franja: más grande y en negrita, sin color de alarma
    assert.ok(/#rioBanda \.rbAlt\{font-size:1\.3em;font-weight:800;[^}]*\}/.test(html) && !/#rioBanda \.rbAlt\{[^}]*color/.test(html));
    // "↑ Índice": se esconde mientras se baja, vuelve al subir un poco, después de un salto y al final de la página
    const ev = {}, b = { hidden: true }, ind = { getBoundingClientRect: () => ({ bottom: 900 - sitio.scrollY }) };
    const antes = { ae: sitio.addEventListener, raf: sitio.requestAnimationFrame, de: sitio.document.documentElement, dae: sitio.document.addEventListener, qs: sitio.document.querySelector };
    Object.assign(elementos, { aIndice: b, indice: ind });
    sitio.addEventListener = (t, f) => { ev[t] = f }; sitio.document.addEventListener = (t, f) => { ev['doc' + t] = f };
    sitio.requestAnimationFrame = f => f(); sitio.innerHeight = 740; sitio.scrollY = 0; sitio.document.documentElement = { scrollHeight: 9000 };
    try {
      S('SALTO=0;botonIndice()');
      const ir = y => { sitio.scrollY = y; ev.scroll(); return b.hidden; };
      assert.ok(b.hidden, 'con el índice a la vista no está');
      for (let y = 100; y <= 2000; y += 100) assert.ok(ir(y), 'bajando, escondido (' + y + ')');
      assert.ok(ir(1990) && !ir(1970), 'al subir un poco aparece');
      assert.ok(!ir(1980) && ir(2000), 'al volver a bajar se esconde');
      assert.ok(!ir(5000), 'después de un salto (enlace, Atrás) aparece');
      assert.ok(ir(5100), 'y se esconde al seguir leyendo');
      ev.docclick({ target: { closest: s => s === 'a[href^="#"]' ? {} : null } });
      assert.ok(!ir(5400), 'un salto corto con un enlace también');
      ev.touchstart(); assert.ok(ir(5500), 'al tocar la pantalla para seguir leyendo, el salto terminó: se esconde');
      S('verSec({scrollIntoView(){}})'); assert.ok(!ir(5800), 'los botones que llevan a una sección cuentan como salto');
      ev.wheel(); for (let y = 5900; y <= 8100; y += 100) assert.ok(ir(y), 'bajando (' + y + ')');
      assert.ok(!ir(8210), 'al final de la página aparece aunque se esté bajando');
      assert.ok(ir(300), 'arriba, con el índice a la vista, nunca');
      // Al tocar un municipio: baja lo justo para ver las tarjetas enteras, sin tapar más de un tercio del mapa
      let mov = null, fondo = 1100;
      const mapa = { getBoundingClientRect: () => ({ top: 150, height: 420 }) }, dias = { getBoundingClientRect: () => ({ bottom: fondo }) };
      elementos.mapa = mapa; sitio.document.querySelector = s => s === '#mInfo .dias' ? dias : null; sitio.scrollBy = o => { mov = o };
      S('asomarTarjetas()'); assert.strictEqual(mov && mov.top, 276, 'tarjetas muy abajo: baja hasta dejar dos tercios del mapa a la vista (' + JSON.stringify(mov) + ')');
      mov = null; fondo = 800; S('asomarTarjetas()'); assert.strictEqual(mov && mov.top, 72, 'tarjetas un poco tapadas: baja lo justo');
      assert.strictEqual(mov.behavior, 'smooth');
      mov = null; fondo = 730; S('asomarTarjetas()'); assert.strictEqual(mov, null, 'ya se ven: no se mueve');
      sitio.document.querySelector = () => null; S('asomarTarjetas()'); assert.strictEqual(mov, null, 'sin tarjetas (faltan datos): no se mueve');
      assert.ok(codigo.includes("elegir(i===M.sel?-1:i,i!==M.sel);if(M.sel>=0&&M.tipo!=='mouse')asomarTarjetas()})") && codigo.includes('if(j>=0){elegir(j===M.sel?-1:j,j!==M.sel);if(M.sel>=0)asomarTarjetas();return}'), 'solo al tocar con el dedo (no con el mouse) y al elegir, no al quitar');
      assert.ok(codigo.includes('if(portal)pasarAlPortal(dy,suave);') && codigo.includes('||FIJO)return;') && codigo.includes('const portal=EMB&&window.parent!==window;if(portal&&!VISTA)return;'), 'en el portal se lo pide al portal con lo que el portal avisa; en la computadora dentro del portal, nada');
    } finally {
      Object.assign(sitio.document, { documentElement: antes.de, addEventListener: antes.dae, querySelector: antes.qs });
      sitio.addEventListener = antes.ae; sitio.requestAnimationFrame = antes.raf;
      for (const k of ['innerHeight', 'scrollY', 'scrollBy']) delete sitio[k];
      for (const k of ['aIndice', 'indice', 'mapa']) delete elementos[k];
      S('SALTO=0');
    }
  });
  prueba('más visual (4/11): regla del puerto en la sección del Paraná, pronóstico en tarjetas y tarjeta del municipio con de dónde sale el color', () => {
    // Regla: el agua a la altura de hoy, las tres marcas con sus valores y el corchete solo cuando el río pasó la alerta
    const rg = h => S(`reglaRio(${h},NIVEL)`);
    for (const h of [0.3, 2.4, 6.2, 6.9, 10.4]) {
      const g = rg(h);
      assert.ok(g.startsWith('<svg class="regla"') && !/NaN|undefined|Infinity/.test(g), 'regla con ' + h);
      assert.ok(g.includes('el río está en ' + S(`nf(${h},2)`) + ' metros'), 'dice la altura para quien no ve el dibujo');
      for (const t of ['Defensas 9,50', 'Evacuación 6,50', 'Alerta 6,00']) assert.ok(g.includes('>' + t + '<'), t);
    }
    const corchete = c => 'stroke="var(--' + c + ')" stroke-width="2.2"';
    assert.ok(!rg(5.5).includes(corchete('amarillo')) && !rg(5.5).includes(corchete('rojo')), 'debajo de la alerta, sin corchete');
    assert.ok(rg(6.2).includes(corchete('amarillo')) && !rg(6.2).includes(corchete('rojo')), 'entre la alerta y la evacuación: corchete amarillo');
    assert.ok(rg(6.9).includes(corchete('rojo')), 'arriba de la evacuación: corchete rojo');
    // La sección del Paraná: regla, número y frases, la aclaración al lado y el pronóstico del INA en tarjetas
    const e = { style: {} }; elementos.rio = e;
    S(`hoy='2027-03-10';LISTO=true;D.rio={datos:{obs:[['2027-03-07',7.02],['2027-03-10',6.9]]},vivo:true,t:new Date()};
      D.prono={datos:{emitido:'2027-03-09T03:00:00.000Z',p:[['2027-03-16',6.3,6.64,7.1],['2027-03-23',5.8,6.31,6.6]]},vivo:true,t:new Date()};pintarRio()`);
    delete elementos.rio;
    const h = e.innerHTML;
    assert.ok(h.startsWith('<div class="rioRegla"><svg class="regla"') && h.includes('Está 40 cm arriba del nivel de evacuación (6,50 m).') && h.includes('Está bajando: bajó 12 cm en 3 días.'), 'regla, número y frases');
    assert.ok(h.includes('<p class="pTit">Lo que prevé el INA</p>') && h.includes('<span class="pA">6,64 m</span><span class="pR">entre 6,30 y 7,10</span>') && h.includes('<span class="pA">6,31 m</span>'), 'pronóstico en tarjetas');
    assert.ok(h.indexOf('Las marcas valen') > 0 && h.indexOf('Las marcas valen') < h.indexOf('Lo que prevé el INA'), 'la aclaración, junto a la regla');
    assert.ok(!h.includes('<b>Pronóstico oficial:</b>'), 'el pronóstico ya no va en un párrafo');
    assert.ok(codigo.includes("e.target.closest('#rio .rioGraf svg')"), 'solo el gráfico se lee con el dedo, la regla no');
    // Tarjeta del municipio: el color del mapa y, en cuadritos, de dónde sale
    // (otras pruebas dejan riesgoRio reemplazado: se vuelve a cargar la del sitio)
    { const a = codigo.indexOf('function riesgoRio(){'); S(codigo.slice(a, codigo.indexOf('\n// ', a))); }
    S(`hoy='2026-10-17';LISTO=true;SMN=SMN_VACIO;D.rio={datos:{obs:[['2026-10-17',6.9]]},vivo:true,t:new Date()};D.prono={datos:null};
      M.R=LOCS.map(()=>({c:'amarillo',et:'Amarillo',por:'x'}));M.est=Object.fromEntries(GEO.mun.map((m,i)=>[i,{c:'verde',ll:{cayo:0,viene:0,max:0}}]));M.tEst=Date.now();M.todos='listo'`);
    const idx = n => S(`GEO.mun.findIndex(m=>m[0]==='${n}')`), pq = n => S(`porQue(${idx(n)},colorDe(${idx(n)}))`);
    let t = pq('Barranqueras');
    assert.ok(t.includes('<i data-c="rojo"></i>Rojo en el mapa') && t.includes('<small>Lluvia</small><span><i data-c="gris"></i>Sin datos') && t.includes('<small>Río Paraná</small><span><i data-c="rojo"></i>Rojo'), t);   // localidad del semáforo: el cuadrito "Lluvia" sale de la lluvia sola (acá no hay datos), no de su color con el SMN
    S(`D.lluvia={datos:{dias:['2026-10-17','2026-10-18','2026-10-19'],mm:LOCS.map(()=>[10,90,0])},vivo:true,t:Date.now()}`);
    assert.ok(pq('Barranqueras').includes('<small>Lluvia</small><span><i data-c="rojo"></i>Rojo'), 'con 100 mm en 3 días, la lluvia en rojo');
    S(`D.lluvia={datos:{dias:['2026-10-17'],mm:LOCS.map(()=>[5])},vivo:true,t:Date.now()}`);
    assert.ok(pq('Barranqueras').includes('<small>Lluvia</small><span><i data-c="verde"></i>Verde'), 'la lluvia sola en verde aunque el semáforo esté en amarillo');
    S(`D.lluvia={datos:null}`);
    t = pq('Resistencia');
    assert.ok(t.includes('Naranja en el mapa') && t.includes('<small>Río Paraná</small><span><i data-c="naranja"></i>Naranja'), 'el río con el techo del municipio: ' + t);
    t = pq('Charata');
    assert.ok(t.includes('Amarillo en el mapa') && !t.includes('Río Paraná') && !t.includes('SMN'), 'interior sin alerta: solo la lluvia');
    const ch = idx('Charata');
    S(`SMN={emitido:'2026-10-17T03:00:00Z',capturado:'2026-10-17T03:00:00Z',fechas:['2026-10-17'],areas:GEO.mun.map((m,i)=>i),alertas:{${ch}:[['2026-10-17',41,0,0,4,4,0]]}};horaAR=()=>5`);
    t = pq('Charata');
    assert.ok(t.includes('<small>Alerta del SMN</small><span><i data-c="naranja"></i>Naranja · ⛈️ hoy'), 'con alerta del SMN: ' + t);
    S(`SMN=SMN_VACIO`);
    assert.strictEqual(S(`porQue(0,{c:'gris'})`), '', 'sin datos, sin cuadritos');
    t = S(`porQue(${idx('Barranqueras')},colorDe(${idx('Barranqueras')}),true)`);
    assert.ok(t.includes('<small>SMN</small><span><i data-c="verde"></i>Sin alertas'), 'sin alertas confirmadas: cuadrito del SMN en lugar del renglón');
    assert.ok(codigo.includes("pq+locInfo(i)+(pq&&(sinSmn||smnDe(i).length)?'':smnInfo(i))") && codigo.includes("medidaInfo(i))+fuenteTxt(i,k)+'</div>'") && !codigo.includes('Superficie:'), 'tarjeta más corta: sin el renglón del SMN repetido y sin la superficie (13/11/2026)');
    const inf = {}; elementos.mInfo = inf; S(`M.sel=${idx('Barranqueras')};pintarInfo();M.sel=-1`); delete elementos.mInfo;
    assert.ok(/\btarj\b/.test(inf.className) && inf.innerHTML.includes('<b class="mNom">Barranqueras</b>') && inf.innerHTML.includes('class="mPor"'), 'el detalle es la tarjeta');
    // Los avisos y la lista del filtro de color siguen como antes (sin tarjeta azul)
    assert.ok(/#mInfo\.tarj\{background:var\(--marino\)/.test(html) && codigo.includes("el.className=(k.c&&k.c!=='gris'?k.c+' ':'')+'tarj'"), 'solo el detalle de un municipio');
    S(`D.prono={datos:null}`);
  });
  prueba('mejoras de la portada (4/11): hora de los datos, barrita de carga, letra grande, actualizar y tu localidad', () => {
    assert.ok(codigo.includes("const LETRA_K='anc-letra';") && html.includes('html.grande{font-size:112.5%}'), 'letra grande recordada');
    assert.ok(html.includes('si pediste la letra más grande') && fs.readFileSync(path.join(raiz, 'privacidad.html'), 'utf8').includes('letra más grande'), 'la privacidad lo cuenta');
    assert.ok(codigo.includes("if(A&&esApp()){A.hidden=false;") && codigo.includes("const ref=esApp()?'<button class=\"pRef"), '"Actualizar" solo en la app');
    assert.ok(html.includes('@media screen and (max-width:599px){html:not(.emb) #btnActualizar{display:none!important}}'), 'en el celular, "Actualizar" va junto a la hora de los datos y no en el encabezado');
    assert.ok(codigo.includes('<span class="pTit"><b>Ir a…</b></span>') && html.includes('hidden>↑ Ir a…</a>'), 'la portada se titula "Ir a…" y el botón de la esquina lo repite');
    assert.ok(codigo.includes("if(!abrirLoc(i,lista)){elegir(i,true);marcarSalto();verSec($('t-mapa'))}"), 'sin ventanas, la localidad va al mapa como antes');
    assert.ok(codigo.includes("const pEspera=()=>LISTO?'Sin datos':pCargando;"), 'barrita mientras carga');
    assert.ok(codigo.includes("'Sin renovar: datos ':'Datos '"), 'hora de los datos, en naranja si está vieja');
  });
  prueba('portada del celular (4/11): un recuadro chico por sección, solo en el celular y fuera del portal', () => {
    assert.ok(html.includes('<nav class="portada" id="portada" aria-label="Ir a: un recuadro por sección"></nav>\n\n  <div class="miLoc"'), 'arriba de "Tu localidad" y del índice');
    assert.ok(html.includes('.portada{display:none}') && /@media screen and \(max-width:599px\)\{\n  html:not\(\.emb\) \.portada\{display:grid\}\n  html:not\(\.emb\) #rioBanda,html:not\(\.emb\) #indice,html:not\(\.emb\) #miLoc\{display:none!important\}/.test(html), 'solo en menos de 600 px y fuera del portal, en lugar de la franja del río, "Tu localidad" y el índice');
    assert.ok(html.includes('.portada{grid-template-columns:repeat(3,minmax(0,1fr))'), 'tres por renglón, para que entre en una pantalla');
    assert.ok(html.includes('@media print{.portada{display:none!important}}'), 'nunca al imprimir');
    assert.ok(codigo.includes("const el=$('portada');if(!el||EMB)return;"), 'en el portal no se arma');
    // los mismos destinos que el índice "Ir a:", más tu localidad
    const ind = /<nav class="indice"[\s\S]*?<\/nav>/.exec(html)[0].match(/href="#[^"]+"/g);
    for (const h of ind) assert.ok(codigo.includes("pT('" + h.slice(6, -1) + "'"), h);
    assert.ok(codigo.includes('data-ploc'), 'tu localidad');
    assert.ok(S(`pFlecha(-0.2)`).includes('bajando') && S(`pFlecha(0.2)`).includes('creciendo') && S(`pFlecha(0.03)`) === '', 'flecha con texto para el lector de pantalla');
    const t = S(`pT('#t-rio','rio','Río Paraná','6,90 m','rojo')`);
    assert.ok(t.includes('class="pT c-rojo"') && t.includes('<span class="pSr">Rojo: </span>'), 'el color con borde y dicho');
    assert.ok(!S(`pT('#t-rio','rio','Río Paraná','2,10 m','verde')`).includes('c-verde'), 'en verde, sin color');
    assert.ok(codigo.includes("const n=por&&por.getClientRects().length?por:ind0;"), '"↑ Índice" sube hasta la portada cuando es la que se ve');
  });
  prueba('avisos al celular (5/11, para todos desde el 21/11): página — botón solo en el celular y fuera del portal', () => {
    assert.ok(codigo.includes('const AVISOS_TODOS=true;'), 'desde el 21/11, para todos los celulares');
    assert.ok(html.includes('<div class="dAv" id="dAv" hidden></div>'), 'el bloque va en la ventana "Tu localidad"');
    const guardado = {}, ls = { getItem: k => k in guardado ? guardado[k] : null, setItem: (k, v) => { guardado[k] = String(v) }, removeItem: k => { delete guardado[k] } };
    const antes = { ls: sitio.localStorage, mm: sitio.matchMedia, loc: sitio.location };
    sitio.localStorage = ls; sitio.navigator = { serviceWorker: {} }; sitio.PushManager = function () {}; sitio.Notification = { permission: 'default' };
    let compu = false; sitio.matchMedia = q => ({ matches: q.includes('hover:hover') ? compu : false });
    sitio.location = { search: '', hash: '' };
    try {
      assert.strictEqual(S('avPuede()'), true, 'cualquier celular, sin enlace especial');
      compu = true; assert.strictEqual(S('avPuede()'), false, 'en la computadora, no'); compu = false;
      delete sitio.PushManager; assert.strictEqual(S('avPuede()'), false, 'navegador sin avisos (iPhone sin agregar a inicio), no'); sitio.PushManager = function () {};
      delete guardado['anc-avisos-prueba'];
      // estado guardado: solo localidad y opciones, revisado
      assert.strictEqual(S('avTema(3,true)'), 'm3a'); assert.strictEqual(S('avTema(3,false)'), 'm3');
      guardado['anc-avisos'] = JSON.stringify({ m: 3, a: true, t: 'm3a', f: 1 });
      assert.strictEqual(S('avEstado().t'), 'm3a'); assert.strictEqual(S('avPuede()'), true, 'quien ya está anotado sigue viendo el botón para darse de baja');
      guardado['anc-avisos'] = JSON.stringify({ m: 3, a: true, t: 'm9', f: 1 }); assert.strictEqual(S('avEstado()'), null, 'tema que no coincide: se descarta');
      guardado['anc-avisos'] = JSON.stringify({ m: 99, a: false, t: 'm99' }); assert.strictEqual(S('avEstado()'), null);
      guardado['anc-avisos'] = '{roto'; assert.strictEqual(S('avEstado()'), null);
    } finally { sitio.localStorage = antes.ls; sitio.matchMedia = antes.mm; sitio.location = antes.loc; delete sitio.navigator; delete sitio.PushManager; delete sitio.Notification; }
    // textos que piden Mariano y el plan
    assert.ok(codigo.includes('Los avisos pueden demorar hasta una hora. Si no te llega un aviso, no quiere decir que no haya alerta: mirá siempre el SMN y Defensa Civil.'));
    assert.ok(codigo.includes("'También las alertas amarillas'") && !codigo.includes('Avisarme también de noche'), 'una sola casilla: la noche es automática');
    assert.ok(codigo.includes("contador(ya?'avisos-cambio':'avisos-alta',true)") && codigo.includes("contador('avisos-baja',true)"), 'el contador suma solo el toque');
    // la biblioteca: copia fija en el sitio, cargada solo al pedir avisos; con la configuración pública del proyecto
    for (const f of ['firebase-app-compat.js', 'firebase-messaging-compat.js']) {
      const t = fs.readFileSync(path.join(raiz, 'firebase', f), 'utf8');
      assert.ok(t.includes(f.includes('app') ? '"firebase","12.19.0"' : '"@firebase/messaging-compat","0.2.30"') && !t.includes('sourceMappingURL'), f + ': la versión de firebase 12.19.0');
      assert.ok(codigo.includes("cargar('/firebase/" + f + "')"), f);
    }
    assert.ok(!html.includes('gstatic.com'), 'nunca desde los servidores de Google');
    assert.ok(codigo.includes("projectId:'rios-y-clima-chaco'") && codigo.includes("const FB_VAPID='BOt_eK-pVmXgGY"), 'proyecto y clave pública de avisos');
    assert.ok(!/localStorage\.setItem\([^)]*(token|id)\b/i.test(codigo), 'el identificador de Firebase no se guarda');
    // regla del navegador
    const toml = fs.readFileSync(path.join(raiz, 'netlify.toml'), 'utf8'), csp = /Content-Security-Policy = "([^"]+)"/.exec(toml)[1];
    assert.ok(/connect-src [^;]*https:\/\/fcmregistrations\.googleapis\.com https:\/\/firebaseinstallations\.googleapis\.com/.test(csp) && /worker-src 'self'/.test(csp));
    assert.ok(/for = "\/avisos-sw\.js"\n  \[headers\.values\]\n    Cache-Control = "no-cache"/.test(toml), 'el service worker no se guarda viejo');
    // privacidad
    const priv = fs.readFileSync(path.join(raiz, 'privacidad.html'), 'utf8');
    assert.ok(priv.includes('<h2>Avisos al celular (si los pedís)</h2>') && priv.includes('Dejar de avisarme') && html.includes('solo si pedís avisos al celular, a Firebase'));
  });
  prueba('avisos al celular: el service worker muestra el aviso y al tocarlo abre la localidad', async () => {
    const ev = {}, mostrado = [], abiertos = [];
    const self = { location: { origin: 'https://panel-alertas-chaco.netlify.app' }, addEventListener: (t, f) => { ev[t] = f },
      registration: { showNotification: (t, o) => { mostrado.push([t, o]); return Promise.resolve() } },
      clients: { matchAll: () => Promise.resolve([]), openWindow: u => { abiertos.push(u); return Promise.resolve() }, claim: () => Promise.resolve() }, skipWaiting() {} };
    vm.runInNewContext(fs.readFileSync(path.join(raiz, 'avisos-sw.js'), 'utf8'), { self, String, JSON, Promise });
    let espera; ev.push({ data: { json: () => ({ notification: { title: 'Alerta naranja por tormentas en Barranqueras', body: 'Naranja…' }, data: { loc: '1' } }) }, waitUntil: p => { espera = p } });
    assert.strictEqual(mostrado[0][0], 'Alerta naranja por tormentas en Barranqueras');
    assert.strictEqual(mostrado[0][1].data.url, 'https://panel-alertas-chaco.netlify.app/?loc=1'); assert.ok(!('tag' in mostrado[0][1]) && !('renotify' in mostrado[0][1]), 'los avisos se acumulan: uno nuevo no tapa al anterior');
    assert.strictEqual(mostrado[0][1].badge, 'https://panel-alertas-chaco.netlify.app/iconos/badge-96.png');
    ev.push({ data: { json: () => ({ data: { loc: '../x' } }) }, waitUntil() {} });
    assert.strictEqual(mostrado[1][1].data.url, 'https://panel-alertas-chaco.netlify.app/', 'localidad rara: solo el sitio');
    let p2; ev.notificationclick({ notification: { close() {}, data: { url: 'https://otro.sitio/' } }, waitUntil: p => { p2 = p } }); await p2;
    assert.strictEqual(abiertos[0], 'https://panel-alertas-chaco.netlify.app/', 'nunca abre otro sitio');
    ev.notificationclick({ notification: { close() {}, data: mostrado[0][1].data }, waitUntil: p => { p2 = p } }); await p2;
    assert.strictEqual(abiertos[1], 'https://panel-alertas-chaco.netlify.app/?loc=1');
    // la página: ?loc= queda como tu localidad y se muestra en el mapa
    assert.ok(codigo.includes("const q=/[?&]loc=(\\d{1,2})(&|$)/.exec(location.search||'');if(!q||EMB)return;") && codigo.includes("guardarMiLoc(i);contador('aviso-tocado',true);"));
  });

  // Copia guardada (18/11/2026): primero internet; la copia solo si falla, tarda más de 8 s o el servidor da error.
  {
    const O = 'https://panel-alertas-chaco.netlify.app', HTML = '<!doctype html><html><head></head><body><p>sitio</p></body></html>';
    const almacen = {}, ev = {}, pedidos = [];
    const caja = n => (almacen[n] = almacen[n] || new Map());
    const caches = { open: async n => { const m = caja(n); return { put: async (k, r) => { m.set(k, r) }, match: async k => { const r = m.get(k); return r ? r.clone() : undefined } } },
      keys: async () => Object.keys(almacen), delete: async n => delete almacen[n] };
    let modo = 'bien';
    const basica = r => { Object.defineProperty(r, 'type', { value: 'basic' }); return r; };
    const fetchSim = async (q) => { const u = typeof q === 'string' ? q : q.url; pedidos.push(u);
      if (modo === 'falla') throw new TypeError('Failed to fetch');
      if (modo === 'cuelga') return new Promise(() => {});
      if (modo === '503') return basica(new Response('caído', { status: 503, headers: { 'content-type': 'text/html' } }));
      if (modo === '429') return basica(new Response('demasiados pedidos', { status: 429, headers: { 'content-type': 'text/html' } }));
      return basica(new Response(u.endsWith('.woff2') ? 'letra' : HTML.replace('sitio', 'sitio ' + modo), { headers: { 'content-type': u.endsWith('.woff2') ? 'font/woff2' : 'text/html; charset=UTF-8', 'content-security-policy': "script-src 'self'", 'content-length': '99' } })); };
    const self = { location: { origin: O }, addEventListener: (t, f) => { ev[t] = f }, skipWaiting() {}, clients: { claim: async () => {} } };
    vm.runInNewContext(fs.readFileSync(path.join(raiz, 'copia-sw.js'), 'utf8'), { self, caches, fetch: fetchSim, Response, Headers, URL, Promise, String, Date,
      setTimeout: (f, ms, a) => setTimeout(f, ms === 8000 ? 5 : ms, a), clearTimeout });
    almacen['rios-copia-0'] = new Map();
    let esp = []; const evento = (url, extra) => { let rta = null; const e = Object.assign({ request: Object.assign({ url: O + url, method: 'GET', mode: 'navigate' }, extra), respondWith: p => { rta = p }, waitUntil: p => esp.push(p) }, {}); ev.fetch(e); return rta; };
    ev.install({ waitUntil: p => esp.push(p) }); await Promise.all(esp); esp = [];
    ev.activate({ waitUntil: p => esp.push(p) }); await Promise.all(esp); esp = [];
    const instalado = [...caja('rios-copia-1').keys()].sort(), viejaBorrada = !almacen['rios-copia-0'];
    modo = 'nueva'; const r1 = await evento('/?loc=3'); const t1 = await r1.text(); await Promise.all(esp); esp = [];
    modo = 'falla'; const r2 = await evento('/?loc=3'); const t2 = await r2.text();
    modo = 'cuelga'; const r3 = await evento('/'); const t3 = await r3.text();
    modo = '503'; const t4 = await (await evento('/')).text();
    modo = '429'; const t429 = await (await evento('/')).text();
    modo = 'falla'; let sinCopia = 'no falló'; try { await evento('/privacidad') } catch (x) { sinCopia = 'falló' }
    const afuera = evento('', { url: 'https://raw.githubusercontent.com/x/datos/servidor.json', mode: 'cors' }), post = evento('/', { method: 'POST' });
    const otro = evento('/robot/lluvia.js', { mode: 'no-cors' });
    prueba('copia guardada: primero internet; sin conexión, la copia marcada con su hora; nunca lo de afuera', () => {
      assert.deepStrictEqual(instalado, ['/', '/fuentes/kanit-700.woff2', '/fuentes/manrope-wght.woff2', '/icono.svg', '/manifest.webmanifest']);
      assert.ok(viejaBorrada, 'al activarse borra copias de versiones anteriores');
      assert.ok(t1.includes('sitio nueva') && !t1.includes('data-copia'), 'con conexión, la página de internet tal cual');
      assert.ok(/<body data-copia="\d{4}-\d\d-\d\dT[\d:.]+Z"><p>sitio nueva/.test(t2), 'sin conexión, la última copia, marcada con la hora en que se guardó');
      assert.strictEqual(r2.headers.get('content-security-policy'), "script-src 'self'", 'la copia conserva la regla del navegador');
      assert.ok(!r2.headers.has('content-length'), 'sin el tamaño viejo');
      assert.ok(t3.includes('data-copia') && t4.includes('data-copia'), 'también si internet no contesta (8 s) o el servidor da error');
      assert.ok(t429.includes('data-copia'), 'y si el límite de pedidos de Netlify frena a esta conexión (429)');
      assert.strictEqual(sinCopia, 'falló', 'sin copia de esa página: el aviso de siempre del navegador');
      assert.ok(afuera === null && post === null && otro === null, 'no toca datos, otros sitios, envíos ni archivos que no son de la página');
      const sw = fs.readFileSync(path.join(raiz, 'copia-sw.js'), 'utf8');
      assert.ok(!/importScripts|eval\(|new Function/.test(sw), 'no carga código de afuera');
      const toml = fs.readFileSync(path.join(raiz, 'netlify.toml'), 'utf8'), csp = /Content-Security-Policy = "([^"]+)"/.exec(toml)[1];
      assert.ok(/connect-src 'self' /.test(csp), 'el service worker cumple la regla del navegador: necesita pedir al propio sitio');
      assert.ok(/for = "\/copia-sw\.js"\n  \[headers\.values\]\n    Cache-Control = "no-cache"/.test(toml), 'la copia guardada no se guarda vieja');
    });
    prueba('copia guardada: la página muestra la franja con la hora y "Probar de nuevo"', () => {
      const el = { hidden: true }, otra = { addEventListener() {} };
      Object.assign(elementos, { copiaAviso: el, copiaOtra: otra });
      S('avisoCopia()'); assert.ok(el.hidden, 'sin copia, no se ve');
      sitio.document.body = { dataset: { copia: '2026-11-17T14:40:00.000Z' } };
      try { S('avisoCopia()') } finally { delete sitio.document.body; delete elementos.copiaAviso; delete elementos.copiaOtra }
      assert.ok(!el.hidden && el.innerHTML.startsWith('<b>Sin conexión con el sitio.</b> Estás viendo la copia guardada en este teléfono (del 17/11') && /11:40 h\)\. Cada dato dice de qué hora es\./.test(el.innerHTML) && el.innerHTML.includes('id="copiaOtra">Probar de nuevo'));
      assert.ok(codigo.includes("if(EMB||location.protocol!=='https:'"), 'nunca dentro del portal');
    });
    prueba('alerta del SMN sin lluvia prevista: tu localidad y "Lluvia por hora" la nombran', () => {
      const r = JSON.parse(S(`(()=>{const antes=[hoy,SMN,MODO,horaAR,D.oficial,M.dMun,LISTO,localStorage.getItem,A.g,A.loc],r={};
        try{
          hoy='2026-12-22';LISTO=true;MODO='nino';let h=10;horaAR=()=>h;
          const F=GEO.mun.findIndex(m=>m[0]==='Makallé'),T=GEO.mun.findIndex(m=>m[0]==='Taco Pozo');let loc='Makallé';localStorage.getItem=k=>k==='anc-mi-localidad'?loc:null;
          D.oficial={datos:{mun:{'Makallé':0},t:new Date().toISOString()},vivo:true,t:new Date()};
          const n=GEO.mun.length;M.dMun={dias:['2026-12-22','2026-12-23'],mm:GEO.mun.map(()=>[0,0]),cod:GEO.mun.map(()=>[3,3])};
          SMN={emitido:'2026-12-22T09:00:00Z',capturado:new Date().toISOString(),fechas:['2026-12-22','2026-12-23'],areas:GEO.mun.map((m,i)=>i),alertas:{},leidas:9};
          SMN.alertas[F]=[['2026-12-22',41,0,3,0,0,1]];
          r.loc=smnLoc(F)&&smnLocTxt(smnLoc(F));r.otra=smnLoc(T);
          r.ojo=ojoSmn(F);r.ojoT=ojoSmn(T);r.todo=ojoSmn(-1);
          r.nino=pLoc();MODO='smn';r.smn=pLoc();MODO='nino';
          h=12;r.paso=smnLoc(F);r.sin=pLoc();r.ojoPaso=ojoSmn(F);h=10;
          SMN.leidas=0;r.vacio=smnLoc(F);SMN.alertas[F]=[['2026-12-22',101,3,3,3,3,0]];r.calor=smnLoc(F)&&smnLoc(F).ev;r.ojoCalor=ojoSmn(F);SMN.leidas=9;r.ojoCalor2=ojoSmn(F);
          SMN.alertas[F]=[['2026-12-23',41,4,0,0,0,0]];r.man10=smnLoc(F);h=20;r.man20=smnLoc(F)&&smnLocTxt(smnLoc(F));r.ojoMan=ojoSmn(F);
        }finally{[hoy,SMN,MODO,horaAR,D.oficial,M.dMun,LISTO,localStorage.getItem,A.g,A.loc]=antes}
        return JSON.stringify(r)})()`));
      const txt = h => h.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
      assert.ok(r.loc.endsWith('SMN: alerta amarilla por tormentas hoy'), r.loc);
      assert.strictEqual(r.otra, null, 'sin alerta en ese municipio, nada');
      assert.strictEqual(r.ojo, ' Ojo: el SMN tiene alerta amarilla por tormentas para hoy a la mañana.');
      assert.strictEqual(r.ojoT, '');
      assert.strictEqual(r.todo, ' Ojo: el SMN tiene alerta amarilla por tormentas para hoy en 1 municipio.');
      assert.ok(txt(r.nino).includes('Monitoreo: sin alerta') && txt(r.nino).includes('SMN: alerta amarilla por tormentas hoy') && !r.nino.includes('Sin lluvia'), txt(r.nino));
      assert.ok(txt(r.smn).includes('SMN: alerta amarilla por tormentas hoy') && !r.smn.includes('pLocNiv'), 'con el botón del SMN no se repite el nivel');
      assert.strictEqual(r.paso, null, 'pasado el horario de la alerta, ya no se nombra');
      assert.ok(txt(r.sin).includes('Sin alerta') && r.sin.includes('Sin lluvia prevista') && !r.sin.includes('Monitoreo:'), 'sin alerta, como siempre, pero "prevista"');
      assert.strictEqual(r.ojoPaso, '');
      assert.strictEqual(r.vacio, null, 'canal vacío: no se afirma nada'); assert.strictEqual(r.calor, 101, 'el calor extremo sale igual, como en el mapa');
      assert.strictEqual(r.ojoCalor + r.ojoCalor2, '', 'el calor no es lluvia');
      assert.strictEqual(r.man10, null); assert.ok(r.man20.endsWith('por tormentas mañana'), r.man20); assert.ok(r.man20.includes('alerta naranja'));
      assert.strictEqual(r.ojoMan, ' Ojo: el SMN tiene alerta naranja por tormentas para mañana de madrugada.');
    });
  }
  console.log('\n' + ok + ' pruebas bien.');
})();
