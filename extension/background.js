/* Calls the FridgeChef AI matching agent (content scripts can't call another origin directly). */
var API = 'https://fridgechef-demo-nik7.netlify.app/api/match';

chrome.runtime.onMessage.addListener(function (msg, _sender, send) {
  if (!msg || msg.type !== 'aiMatch') return;
  fetch(API, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ items: msg.items }) })
    .then(function (r) { return r.ok ? r.json() : { picks: [] }; })
    .then(function (d) { send(d); })
    .catch(function () { send({ picks: [] }); });
  return true; // async reply
});
