// A page that arrives but never starts. The picture of a screen is sent with the page; the program
// that makes it work comes after, in separate files. If those do not arrive (a release switching
// versions mid-load, the Wi-Fi dropping at that moment), the tablet shows a perfect-looking screen
// that answers no tap and talks to nobody, and nothing of ours is running to notice. On 2026-11-30
// the shop's kiosk sat like that for eleven minutes after a release.
//
// So the three screens nobody sits at carry these few lines inside the page itself: if the app has
// not said "started" WAIT_MS after the page loaded, and the shop's server answers, load the page
// again. At most MAX times in WINDOW_MS, so a page that can never start does not reload for ever.
// Plain old JavaScript on purpose: it must run where nothing else did.
export const START_WAIT_MS = 30_000;
const WATCHDOG = `(function(){
var K='benne14.startwatch',WAIT=${START_WAIT_MS},AGAIN=15000,MAX=3,WINDOW=600000;
function look(){
  if(window.__b14started)return;
  fetch('/api/ping',{cache:'no-store'}).then(function(r){return r.ok?r.json():null}).then(function(j){
    if(window.__b14started)return;
    if(!j||!j.ok){setTimeout(look,AGAIN);return}
    var now=Date.now(),past=[];
    try{past=JSON.parse(sessionStorage.getItem(K)||'[]').filter(function(t){return now-t<WINDOW})}catch(e){}
    if(past.length>=MAX)return;
    past.push(now);
    try{sessionStorage.setItem(K,JSON.stringify(past))}catch(e){return}
    location.reload();
  }).catch(function(){setTimeout(look,AGAIN)});
}
setTimeout(look,WAIT);
})();`;

export function StartWatch() {
  return <script dangerouslySetInnerHTML={{ __html: WATCHDOG }} />;
}
