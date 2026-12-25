// A page arrives as finished HTML: its controls are on screen before the scripts that work them.
// This small script comes with the HTML itself, ahead of the controls. It keeps a tap the app
// couldn't answer yet, marks the control (data-tapped, styled in globals.css), and hands the tap
// over when the control says it works (use-early.ts). Nobody has to tap twice.
//
// "Did the app answer?" is preventDefault, which every handler behind a data-early control calls.
// It is asked after the event is over, and only a tap without an answer is kept: a tap never
// counts twice.
//
// A tap is noted in the capture phase, on the window, before React sees it. Once React listens but
// the page, or the part of it that was tapped, isn't hydrated yet, it stops a click there and
// then: a listener that waits for the click to bubble up never hears of it. React doesn't stop
// submits; those are caught at the end, where the browser can still be kept from sending the form.
//
// One tap is kept per name, the last one, in the order they came: another person, then a time.
// A later tap the app did answer clears the kept one of that name.
//
// Plain ES5 in a string: it is sent as it stands, not compiled.
export const EARLY_SCRIPT = `(function(){
var kept=[],handing=false,again=false,ours=null;
function drop(name){
  for(var i=kept.length;i--;)if(kept[i].name===name)kept.splice(i,1)[0].el.removeAttribute("data-tapped");
}
function keep(tap){
  drop(tap.name);
  tap.el.setAttribute("data-tapped","");
  kept.push(tap);
}
function answered(tap){
  var init={bubbles:true,cancelable:true};
  if(tap.form)init.submitter=tap.by;
  return !tap.el.dispatchEvent(tap.form?new SubmitEvent("submit",init):new MouseEvent("click",init));
}
function replay(){
  if(handing){again=true;return;}
  handing=true;
  try{
    do{
      again=false;
      kept.slice().forEach(function(tap){
        if(!tap.el.isConnected||!tap.el.hasAttribute("data-early")||answered(tap))drop(tap.name);
      });
    }while(again&&kept.length);
  }finally{handing=false;}
}
function control(e){
  var el=!handing&&e.target.closest?e.target.closest("[data-early]"):null;
  return !el||el.tagName==="FORM"||el.getAttribute("aria-disabled")==="true"?null:el;
}
function note(e){
  var el=control(e);
  if(!el||e.type==="keydown"&&(el.tagName==="BUTTON"||e.key!==" "&&e.key!=="Enter"))return;
  var name=el.getAttribute("data-early");
  setTimeout(function(){
    if(e.defaultPrevented&&ours!==e)drop(name);
    else{keep({name:name,el:el});replay();}
  },0);
}
addEventListener("click",note,true);
addEventListener("keydown",note,true);
addEventListener("click",function(e){
  var el=control(e);
  if(el&&e.defaultPrevented)drop(el.getAttribute("data-early"));
});
addEventListener("keydown",function(e){
  var el=control(e);
  if(el&&el.tagName!=="BUTTON"&&e.key===" "&&!e.defaultPrevented){ours=e;e.preventDefault();}
});
addEventListener("submit",function(e){
  var form=e.target,name=form.getAttribute("data-early");
  if(handing||!name)return;
  if(e.defaultPrevented){drop(name);return;}
  e.preventDefault();
  keep({name:name,el:form,form:true,by:e.submitter});
  setTimeout(replay,0);
});
kept.replay=replay;window.__early=kept;
})()`;
