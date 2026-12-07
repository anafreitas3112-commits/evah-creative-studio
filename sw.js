// Evah Agência: service worker só para o app poder ser instalado. Não guarda nada em cache:
// a página e os dados vêm sempre da internet (assim nunca aparece versão velha).
// Sem internet, mostra um aviso simples em vez da tela de erro do navegador.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
self.addEventListener("fetch", (e) => {
  if (e.request.mode !== "navigate") return;
  e.respondWith(fetch(e.request).catch(() => new Response(
    '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Evah Agência</title>' +
    '<body style="font:16px system-ui;background:#f5f5f0;color:#173b34;display:flex;align-items:center;justify-content:center;height:100vh;margin:0;text-align:center">' +
    '<div><b style="font-size:28px">evah.</b><p>Sem internet agora.<br>Confira a conexão e abra de novo.</p></div>',
    { headers: { "Content-Type": "text/html; charset=utf-8" } })));
});
