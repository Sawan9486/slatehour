// A page arrives as finished HTML: its controls are on screen before the scripts that work them.
// This small script comes with the HTML itself, ahead of the controls. It keeps a tap the app
// couldn't answer yet and marks the control (data-tapped, styled in globals.css), and
// EarlyReplay hands the tap over once the app is running. Nobody has to tap twice.
//
// Only controls that ask for it: data-early="name". One tap is kept per name, the last one, in the
// order they came: another person, then a time. "Did the app answer?" is preventDefault, which
// every handler behind a data-early control calls. The listeners sit on the window, so they run
// after React's.
//
// Plain ES5 in a string: it is sent as it stands, not compiled.
export const EARLY_SCRIPT = `(function(){
var kept=window.__early=[];
function keep(el,by){
  var name=el.getAttribute("data-early");
  for(var i=kept.length;i--;)if(kept[i].name===name)kept.splice(i,1)[0].el.removeAttribute("data-tapped");
  el.setAttribute("data-tapped","");
  kept.push({name:name,el:el,by:by||null});
}
function control(e){
  var el=e.defaultPrevented||!e.target.closest?null:e.target.closest("[data-early]");
  return !el||el.tagName==="FORM"||el.getAttribute("aria-disabled")==="true"?null:el;
}
addEventListener("click",function(e){var el=control(e);if(el)keep(el);});
addEventListener("keydown",function(e){
  var el=e.key===" "||e.key==="Enter"?control(e):null;
  if(el&&el.tagName!=="BUTTON"){e.preventDefault();keep(el);}
});
addEventListener("submit",function(e){
  var form=e.target;
  if(e.defaultPrevented||!form.hasAttribute("data-early"))return;
  e.preventDefault();keep(form,e.submitter);
});
})()`;

export type EarlyTap = { name: string; el: HTMLElement; by: HTMLElement | null };

/** Hands the kept taps to the app, in order, and forgets them. */
export function replayEarlyTaps(kept: EarlyTap[] | undefined): void {
  for (const { el, by } of kept?.splice(0) ?? []) {
    el.removeAttribute("data-tapped");
    if (!el.isConnected) continue; // for example a time that was taken meanwhile
    if (el instanceof HTMLFormElement) el.requestSubmit(by);
    else el.click();
  }
}
