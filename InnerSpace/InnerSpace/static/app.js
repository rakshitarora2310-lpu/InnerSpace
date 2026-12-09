const $ = id => document.getElementById(id);
const labels = {happy:"😊 Happy",sad:"😔 Sad",angry:"😤 Angry",fearful:"😟 Anxious / fearful",disgusted:"😖 Disgusted",surprised:"😮 Surprised",neutral:"😌 Neutral"};
const pageTitles = {home:"Overview",scan:"Emotion check-in",journal:"My journal",chat:"Community",sounds:"Sound sanctuary"};
const roomInfo={general:{name:"Community Lounge",icon:"💬",desc:"One shared space for everyone.",prompts:["How has your day been so far?","Today I could use a little encouragement.","One small win from my day was…","What helps you unwind after a busy day?"]}};
let user=null, currentPage="home", selectedMood=null, expressionMood=null, lastMood=null, room="general", editId=null, journalEntries=[], chatTimer=null, chatVersion="", chatRequest=0, cameraStream=null, modelPromise=null;
const el = (tag, text, className) => {
  const node=document.createElement(tag);
  if(text!==undefined) node.textContent=text;
  if(className) node.className=className;
  return node;
};
const dateText = value => new Date(value).toLocaleString(undefined,{month:"short",day:"numeric",hour:"numeric",minute:"2-digit"});
function notice(message="",isError=false){$("notice").textContent=message;$("notice").classList.toggle("error",isError);}
async function api(path, method="GET", data={}){
  const options={method,credentials:"same-origin"};
  if(method!=="GET"){options.headers={"Content-Type":"application/json"};options.body=JSON.stringify(data);}
  const response=await fetch("/api/"+path,options);
  const result=await response.json();
  if(!response.ok) throw new Error(result.error||"Something went wrong.");
  return result;
}
function requireUser(){if(!user){openAuth();return false;}return true;}
function handleError(e){notice(e.message||"Unable to complete the action.",true);}
function go(page){
  if(!pageTitles[page])return;
  if(currentPage==="scan"&&page!=="scan")stopCamera();
  if(chatTimer){clearInterval(chatTimer);chatTimer=null;}
  if(page!=="chat")chatRequest++;
  currentPage=page;$("pageTitle").textContent=pageTitles[page];notice();
  document.querySelectorAll(".page").forEach(n=>n.classList.toggle("active",n.id===page));
  document.querySelectorAll(".nav").forEach(n=>n.classList.toggle("active",n.dataset.page===page));
  if(page==="home"){loadStats();loadCalendar();}
  if(page==="scan")loadMoods();
  if(page==="journal")loadJournals();
  if(page==="chat"){chatVersion="";loadChat(true);if(user)chatTimer=setInterval(()=>loadChat(),3000);}
  if(page==="sounds")updateSoundSuggestion();
}
document.querySelectorAll("[data-page],[data-go]").forEach(b=>b.addEventListener("click",()=>go(b.dataset.page||b.dataset.go)));
document.querySelector(".brand").addEventListener("click",e=>{e.preventDefault();go("home");});
$("date").textContent=new Date().toLocaleDateString(undefined,{weekday:"long",month:"short",day:"numeric"});

let registering=false;
function setAuthMode(value){
  registering=value;$("nameField").hidden=!value;$("authName").required=value;$("authTitle").textContent=value?"Make space for yourself.":"Welcome back.";$("authSubmit").textContent=value?"Create account":"Sign in";$("switchAuth").textContent=value?"Already registered? Sign in":"New here? Create account";$("authError").textContent="";
}
function openAuth(){setAuthMode(false);$("authForm").reset();$("authDialog").showModal();}
$("closeAuth").onclick=()=>$("authDialog").close();
$("switchAuth").onclick=()=>setAuthMode(!registering);
function setUser(value){
  user=value;chatRequest++;chatVersion="";journalEntries=[];lastMood=null;selectedMood=null;expressionMood=null;$("expression").replaceChildren();
  $("account").querySelector("span").textContent=user?user.name+" · Sign out":"Sign in";
  calendarItems=[];renderCalendar();renderMoodPicker();resetJournal();go(currentPage);
}
$("account").onclick=async()=>{if(!user)return openAuth();try{await api("logout","POST");setUser(null);notice("Signed out.");}catch(e){handleError(e);}};
$("authForm").onsubmit=async e=>{
  e.preventDefault();$("authSubmit").disabled=true;
  try{const result=await api(registering?"register":"login","POST",{name:$("authName").value,email:$("authEmail").value,password:$("authPassword").value});$("authDialog").close();setUser(result.user);notice("Welcome, "+user.name+".");}
  catch(err){$("authError").textContent=err.message;}finally{$("authSubmit").disabled=false;}
};
async function loadStats(){
  $("totalMoods").textContent="—";$("totalJournals").textContent="—";$("moodStats").textContent="Sign in to see your reflections.";
  if(!user)return;
  const uid=user._id;
  try{const stats=await api("stats");if(user?._id!==uid)return;
    const total=stats.moods.reduce((a,b)=>a+b.count,0);$("totalMoods").textContent=total;$("totalJournals").textContent=stats.journals;$("moodStats").replaceChildren();
    if(!total){$("moodStats").textContent="Your mood history will appear here.";return;}
    stats.moods.forEach(item=>{const row=el("div",undefined,"statrow");row.append(el("span",item.mood));const bar=el("div",undefined,"bar"),inner=el("i");inner.style.width=(item.count/total*100)+"%";bar.append(inner);row.append(bar,el("span",String(item.count)));$("moodStats").append(row);});
  }catch(e){handleError(e);}
}
function renderMoodPicker(){
  $("moodPicker").replaceChildren();
  Object.entries(labels).forEach(([mood,label])=>{const b=el("button",label,"mood"+(selectedMood===mood?" selected":""));b.setAttribute("aria-pressed",String(selectedMood===mood));b.onclick=()=>{selectedMood=mood;renderMoodPicker();};$("moodPicker").append(b);});
  $("saveMood").disabled=!selectedMood;
}
async function loadMoods(){
  $("moodHistory").textContent=user?"No check-ins yet.":"Sign in to save and view your check-ins.";
  if(!user)return;
  const uid=user._id;
  try{const result=await api("moods");if(user?._id!==uid)return;if(result.items.length){lastMood=result.items[0].mood;$("moodHistory").replaceChildren();result.items.slice(0,6).forEach(item=>{const n=el("div",undefined,"history-row");n.append(el("span",labels[item.mood]||item.mood),el("small",dateText(item.created_at)));$("moodHistory").append(n);});}}
  catch(e){handleError(e);}
}
$("saveMood").onclick=async()=>{if(!requireUser())return;try{await api("moods","POST",{mood:selectedMood,source:expressionMood===selectedMood?"expression-confirmed":"self-report"});lastMood=selectedMood;notice("Your check-in has been saved.");selectedMood=null;expressionMood=null;renderMoodPicker();loadMoods();}catch(e){handleError(e);}};
function loadModels(){
  if(modelPromise)return modelPromise;
  modelPromise=(async()=>{
    if(!window.faceapi){await new Promise((resolve,reject)=>{const script=document.createElement("script");script.src="https://cdn.jsdelivr.net/npm/face-api.js@0.22.2/dist/face-api.min.js";script.onload=resolve;script.onerror=()=>reject(new Error("Face recognition library could not load."));document.head.append(script);});}
    const modelURL="https://cdn.jsdelivr.net/gh/justadudewhohacks/face-api.js@0.22.2/weights";
    await Promise.all([faceapi.nets.tinyFaceDetector.loadFromUri(modelURL),faceapi.nets.faceExpressionNet.loadFromUri(modelURL)]);
  })().catch(e=>{modelPromise=null;throw e;});
  return modelPromise;
}
let cameraGeneration=0;
$("startCam").onclick=async()=>{
  const gen=++cameraGeneration;
  $("startCam").disabled=true;$("scanStatus").textContent="Requesting camera access…";
  try{
    if(!navigator.mediaDevices?.getUserMedia)throw new Error("Camera requires localhost or HTTPS.");
    const stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:"user"},audio:false});
    if(gen!==cameraGeneration||currentPage!=="scan"){stream.getTracks().forEach(t=>t.stop());return;}
    cameraStream=stream;$("camera").srcObject=stream;$("camera").style.display="block";$("cameraEmpty").hidden=true;$("stopCam").disabled=false;
    await $("camera").play();
    $("scanStatus").textContent="Loading expression models (internet required for first load)…";
    await loadModels();
    if(gen===cameraGeneration&&cameraStream){$("analyze").disabled=false;$("scanStatus").textContent="Ready. Look toward the camera.";}
  }catch(e){if(gen!==cameraGeneration)return;stopCamera();$("scanStatus").textContent=e.message+" You can still choose your mood manually.";}
};
function stopCamera(){
  cameraGeneration++;
  cameraStream?.getTracks().forEach(t=>t.stop());cameraStream=null;$("camera").srcObject=null;$("camera").style.display="none";$("cameraEmpty").hidden=false;$("startCam").disabled=false;$("analyze").disabled=true;$("stopCam").disabled=true;$("scanStatus").textContent="Camera off. No facial images saved.";
}
$("stopCam").onclick=stopCamera;
$("analyze").onclick=async()=>{
  if(!cameraStream)return;$("analyze").disabled=true;const gen=cameraGeneration;
  try{const results=await faceapi.detectAllFaces($("camera"),new faceapi.TinyFaceDetectorOptions({inputSize:224,scoreThreshold:0.5})).withFaceExpressions();
    if(gen!==cameraGeneration)return;
    $("expression").replaceChildren();expressionMood=null;
    if(results.length!==1){$("scanStatus").textContent=results.length?"Please make sure only one face is in view.":"No face detected. Try better lighting.";return;}
    const scores=Object.entries(results[0].expressions).sort((a,b)=>b[1]-a[1]);
    expressionMood=scores[0][0];const result=el("div",undefined,"expression-result");
    const top=el("div",undefined,"expression-top");
    top.append(el("div",moodEmoji[expressionMood]||"·","expression-emoji"),el("strong","Detected expression: "+expressionMood));
    top.append(el("span",Math.round(scores[0][1]*100)+"%","expression-percent"));result.append(top);
    result.append(el("p","All seven model scores describe facial patterns, not your actual mood.","muted"));
    const palette={happy:"#f5c96d",neutral:"#8ed8c6",sad:"#82a9f5",angry:"#f18a9f",fearful:"#b795f8",surprised:"#f1a66f",disgusted:"#9acb82"};
    const chart=el("div",undefined,"expression-chart");
    const ring=el("div",undefined,"expression-donut");
    const total=scores.reduce((sum,[,score])=>sum+Math.max(0,score),0);
    let cursor=0;
    const segments=scores.filter(([,score])=>score>0).map(([name,score])=>{
      const start=cursor;cursor+=score/(total||1)*100;
      return (palette[name]||"#a78bfa")+" "+start+"% "+Math.min(100,cursor)+"%";
    });
    ring.style.background=segments.length?"conic-gradient("+segments.join(",")+")":"#ffffff15";
    ring.setAttribute("role","img");ring.setAttribute("aria-label",scores.map(([name,score])=>name+" "+Math.round(score*100)+" percent").join(", "));
    const center=el("div",undefined,"donut-center");
    center.append(el("span",moodEmoji[expressionMood]||"·","donut-emoji"),el("strong",Math.round(scores[0][1]*100)+"%"),el("small",expressionMood));ring.append(center);
    const legend=el("div",undefined,"expression-legend");
    scores.forEach(([name,score])=>{
      const row=el("div",undefined,"legend-row");
      const dot=el("span",undefined,"legend-dot");dot.style.background=palette[name]||"#a78bfa";
      row.append(dot,el("span",name,"legend-name"),el("strong",Math.round(score*100)+"%"));legend.append(row);
    });
    chart.append(ring,legend);result.append(chart);
    const thoughts={
      happy:"If you're feeling happy, take a moment to enjoy it. Small joys are worth celebrating.",
      sad:"If you're feeling sad, you don't have to have everything figured out. Give yourself some kindness and time.",
      angry:"If you're feeling angry, it's okay to pause before responding. Your feelings deserve space.",
      fearful:"If you're feeling worried, try taking things one small step at a time.",
      disgusted:"If something feels unpleasant, give yourself permission to step away for a moment.",
      surprised:"If something caught you off guard, take a moment to process it at your own pace.",
      neutral:"You don't have to feel a particular way today. A quiet moment is enough."
    };
    const memes={happy:["POV: the little things finally hit different.","Me when life gives me a tiny win."],sad:["Even tiny paws need a rest sometimes.","When the day is heavy, one small step is enough."],angry:["Taking five before the dramatic speech.","Me choosing peace (and a snack)."],fearful:["Tiny cat, big feelings. One step at a time.","When your brain is doing too much, pause."],disgusted:["Not my vibe. Respectfully moving on.","Me setting a very tiny boundary."],surprised:["Well, that was not on my bingo card.","Plot twist! Taking a moment to process."],neutral:["Head empty. Just existing.","A quiet little moment counts too."]};
    const thought=el("div",undefined,"thought-card meme-card");thought.setAttribute("role","status");
    thought.append(el("small","✦ YOUR MOOD MEME"));
    const img=el("img",undefined,"mood-meme");img.src="/static/memes/"+(memes[expressionMood]?expressionMood:"neutral")+".jpg";img.alt="Cat photo matching the suggested expression";
    const options=memes[expressionMood]||memes.neutral;let memeIndex=Math.floor(Math.random()*options.length);
    const frame=el("div",undefined,"meme-photo-frame");frame.append(img);
    const pinned=el("div",undefined,"meme-pinned-note");const pin=el("span","📌","meme-pin");pin.setAttribute("aria-hidden","true");
    const caption=el("strong",options[memeIndex],"meme-caption");
    pinned.append(pin,caption,el("p",thoughts[expressionMood]||"Check in with yourself at your own pace."));frame.append(pinned);thought.append(frame);
    const next=el("button","↻ Another caption","meme-next");next.type="button";next.onclick=()=>{memeIndex=(memeIndex+1)%options.length;caption.textContent=options[memeIndex];};thought.append(next);
    const close=el("button","×","thought-close");close.setAttribute("aria-label","Dismiss thought");close.onclick=()=>thought.remove();thought.append(close);result.append(thought);
    $("expression").append(result);selectedMood=null;renderMoodPicker();$("scanStatus").textContent="Choose your own mood on the right to confirm or correct the suggestion.";
  }catch(e){$("scanStatus").textContent="Could not analyze the image. Try again or choose a mood manually.";}
  finally{if(gen===cameraGeneration&&cameraStream)$("analyze").disabled=false;}
};
function resetJournal(){editId=null;$("journalForm").reset();$("journalSave").textContent="Save entry";$("cancelEdit").hidden=true;}
$("cancelEdit").onclick=resetJournal;
async function loadJournals(){
  $("journalList").textContent=user?"No entries yet.":"Sign in to view your entries.";
  if(!user)return;const uid=user._id;
  try{const {items}=await api("journal");if(user?._id!==uid)return;journalEntries=items;if(!items.length)return;$("journalList").replaceChildren();
    items.forEach(entry=>{const box=el("div",undefined,"entry");box.append(el("h3",entry.title),el("small",dateText(entry.created_at)),el("p",entry.content));const edit=el("button","Edit");edit.onclick=()=>{editId=entry._id;$("journalTitle").value=entry.title;$("journalContent").value=entry.content;$("journalSave").textContent="Update entry";$("cancelEdit").hidden=false;$("journalTitle").focus();};const del=el("button","Delete","danger");del.onclick=async()=>{if(!confirm("Delete this private journal entry?"))return;try{await api("journal/"+entry._id,"DELETE");if(editId===entry._id)resetJournal();loadJournals();notice("Entry deleted.");}catch(e){handleError(e);}};box.append(edit,del);$("journalList").append(box);});
  }catch(e){handleError(e);}
}
$("journalForm").onsubmit=async e=>{e.preventDefault();if(!requireUser())return;try{await api(editId?"journal/"+editId:"journal",editId?"PATCH":"POST",{title:$("journalTitle").value,content:$("journalContent").value});resetJournal();loadJournals();notice("Your private entry has been saved.");}catch(err){handleError(err);}};
function renderRoom(){
 const info=roomInfo[room];$("roomName").textContent=info.name;$("roomAvatar").textContent=info.icon;$("roomDescription").textContent=info.desc;
 $("roomPrompts").replaceChildren();info.prompts.forEach(prompt=>{const b=el("button",prompt,"conversation-prompt");b.type="button";b.onclick=()=>{$("chatContent").value=prompt;updateChatChars();$("chatContent").focus();};$("roomPrompts").append(b);});
}
function updateChatChars(){$("chatChars").textContent=$("chatContent").value.length+" / 700";}
function filterChat(){const query=$("chatSearch").value.trim().toLowerCase();const all=Array.from($("messages").querySelectorAll(".message"));let count=0;all.forEach(m=>{m.hidden=!m.textContent.toLowerCase().includes(query);if(!m.hidden)count++;});$("chatCount").textContent=count+" message"+(count===1?"":"s")+" shown";}
$("chatSearch").oninput=filterChat;$("chatContent").oninput=updateChatChars;

renderRoom();
async function loadChat(force=false){
  const seq=++chatRequest, activeRoom=room, uid=user?._id;
  if(!user){$("messages").textContent="Sign in to join the conversation.";filterChat();return;}
  if(force)$("messages").textContent="Loading conversation…";
  try{const {items}=await api("chat/"+activeRoom);if(seq!==chatRequest||user?._id!==uid||room!==activeRoom||currentPage!=="chat")return;
    const key=JSON.stringify(items);if(!force&&key===chatVersion)return;chatVersion=key;let messages=$("messages"),atBottom=messages.scrollHeight-messages.scrollTop-messages.clientHeight<70;messages.replaceChildren();
    if(!items.length){messages.textContent="No messages yet. Start a kind conversation.";filterChat();return;}
    items.forEach(item=>{const box=el("div",undefined,"message");const avatar=el("span",(item.name||"?").trim().slice(0,1).toUpperCase(),"message-avatar");avatar.setAttribute("aria-hidden","true");box.append(avatar,el("strong",item.name));if(item.verified)box.append(el("span","✓ Verified "+item.role,"badge"));const report=el("button","Report","report");report.onclick=async()=>{const reason=prompt("Why should this message be reviewed?");if(reason===null)return;try{await api("reports","POST",{message_id:item._id,reason});notice("Report submitted for review.");}catch(e){handleError(e);}};box.append(report,el("p",item.content),el("small",dateText(item.created_at)));messages.append(box);});
    filterChat();if(atBottom||force)messages.scrollTop=messages.scrollHeight;
  }catch(e){if(seq===chatRequest)$("messages").textContent=e.message;}
}
$("chatForm").onsubmit=async e=>{e.preventDefault();if(!requireUser())return;try{await api("chat/"+room,"POST",{content:$("chatContent").value});$("chatContent").value="";updateChatChars();loadChat(true);}catch(e){handleError(e);}};
let audioCtx=null, audioSources=[], master=null, activeSound=null;
let lastSound="rain", soundPaused=false;
const soundPresets={"white": {"name": "White noise", "kind": "white", "cutoff": 4500, "rate": 0}, "brown": {"name": "Deep brown noise", "kind": "brown", "cutoff": 450, "rate": 0}, "pink": {"name": "Pink noise", "kind": "pink", "cutoff": 2200, "rate": 0}, "study": {"name": "Study room", "kind": "brown", "cutoff": 950, "rate": 0}, "meditation": {"name": "Meditation drone", "kind": "tone", "cutoff": 0, "rate": 0}, "breath": {"name": "Breathing waves", "kind": "brown", "cutoff": 800, "rate": 0.125}, "night": {"name": "Night ambience", "kind": "brown", "cutoff": 350, "rate": 0.07}, "fire": {"name": "Fireplace texture", "kind": "crackle", "cutoff": 1600, "rate": 0.18}, "stream": {"name": "Gentle stream", "kind": "pink", "cutoff": 1800, "rate": 0.4}, "space": {"name": "Space hum", "kind": "tone", "cutoff": 0, "rate": 0}, "rain": {"name": "Soft rain", "kind": "white", "cutoff": 2600, "rate": 0}, "ocean": {"name": "Ocean drift", "kind": "brown", "cutoff": 650, "rate": 0.12}, "forest": {"name": "Forest breeze", "kind": "brown", "cutoff": 1100, "rate": 0.23}, "tone": {"name": "Quiet tones", "kind": "tone", "cutoff": 0, "rate": 0}};
const soundNames=Object.fromEntries(Object.entries(soundPresets).map(([key,preset])=>[key,preset.name]));
let soundGeneration=0;
function stopSound(){
  soundGeneration++;
  audioSources.forEach(s=>{try{s.stop();s.disconnect();}catch(e){}});audioSources=[];
  if(audioCtx){audioCtx.close().catch(()=>{});audioCtx=null;}master=null;activeSound=null;soundPaused=false;
  document.querySelector(".player").classList.remove("paused");$("playing").textContent="Nothing selected";$("stopSound").disabled=true;$("toggleSound").textContent="▶";$("toggleSound").setAttribute("aria-label","Play sound");
  document.querySelectorAll("[data-sound]").forEach(b=>{b.classList.remove("active");b.setAttribute("aria-pressed","false");b.querySelector(".play").textContent="▶";});
}
async function playSound(type){
  if(activeSound===type){stopSound();return;}stopSound();
  const generation=soundGeneration,preset=soundPresets[type];if(!preset)return;
  try{
    const ctx=new (window.AudioContext||window.webkitAudioContext)();audioCtx=ctx;await ctx.resume();
    if(generation!==soundGeneration||audioCtx!==ctx)return;
    master=ctx.createGain();master.gain.value=Number($("volume").value)/100*.22;master.connect(ctx.destination);
    if(preset.kind==="tone"){
      const frequencies=type==="meditation"?[110,164.81,220]:type==="space"?[73.42,110,146.83]:[130.81,196,261.63];
      frequencies.forEach((f,i)=>{const osc=ctx.createOscillator(),gain=ctx.createGain();osc.type="sine";osc.frequency.value=f;gain.gain.value=.18;osc.connect(gain).connect(master);osc.start();audioSources.push(osc);
        if(type!=="tone"){const lfo=ctx.createOscillator(),depth=ctx.createGain();lfo.frequency.value=.07+i*.025;depth.gain.value=.07;lfo.connect(depth).connect(gain.gain);lfo.start();audioSources.push(lfo);}
      });
    }else{
      const buffer=ctx.createBuffer(1,ctx.sampleRate*8,ctx.sampleRate),data=buffer.getChannelData(0);let last=0,pink=0,slow=0,crackle=0;
      for(let i=0;i<data.length;i++){
        const white=Math.random()*2-1;last=.985*last+.015*white;pink=.86*pink+.14*white;slow=.997*slow+.003*white;
        if(Math.random()<.0007)crackle=(Math.random()-.5)*.65;crackle*=.94;
        data[i]=preset.kind==="white"?white:preset.kind==="pink"?(pink*.9+slow*2+white*.13):preset.kind==="crackle"?last*3+crackle:last*4;
      }
      // Smooth the loop boundary to avoid repetitive clicks.
      const fade=Math.min(700,Math.floor(data.length/4));for(let i=0;i<fade;i++){data[i]*=i/fade;data[data.length-1-i]*=i/fade;}
      const source=ctx.createBufferSource();source.buffer=buffer;source.loop=true;const filter=ctx.createBiquadFilter();filter.type="lowpass";filter.frequency.value=preset.cutoff;source.connect(filter);
      const wave=ctx.createGain();wave.gain.value=.65;filter.connect(wave).connect(master);source.start();audioSources.push(source);
      if(preset.rate){const osc=ctx.createOscillator(),depth=ctx.createGain();osc.frequency.value=preset.rate;depth.gain.value=.28;osc.connect(depth).connect(wave.gain);osc.start();audioSources.push(osc);}
    }
    activeSound=type;lastSound=type;soundPaused=false;$("playing").textContent=soundNames[type];$("stopSound").disabled=false;$("toggleSound").textContent="Ⅱ";$("toggleSound").setAttribute("aria-label","Pause sound");
    const b=document.querySelector('[data-sound="'+type+'"]');b.classList.add("active");b.setAttribute("aria-pressed","true");b.querySelector(".play").textContent="■";
  }catch(e){if(generation===soundGeneration){stopSound();notice("Audio could not start in this browser.",true);}}
}
document.querySelectorAll("[data-sound]").forEach(b=>{b.setAttribute("aria-pressed","false");b.onclick=()=>playSound(b.dataset.sound);});
$("volume").oninput=()=>{if(master)master.gain.value=Number($("volume").value)/100*.22;};$("stopSound").onclick=stopSound;
$("toggleSound").onclick=async()=>{
  if(!activeSound)return playSound(lastSound);
  try{
    if(soundPaused){await audioCtx.resume();soundPaused=false;$("toggleSound").textContent="Ⅱ";$("toggleSound").setAttribute("aria-label","Pause sound");}
    else{await audioCtx.suspend();soundPaused=true;$("toggleSound").textContent="▶";$("toggleSound").setAttribute("aria-label","Resume sound");}
    $("playing").textContent=soundNames[activeSound]+(soundPaused?" · Paused":"");
    document.querySelector(".player").classList.toggle("paused",soundPaused);
  }catch(e){notice("Audio control could not be completed.",true);}
};
function stepSound(direction){const names=Array.from(document.querySelectorAll("[data-sound]:not([hidden])")).map(b=>b.dataset.sound);if(!names.length)return;const i=names.indexOf(activeSound||lastSound);playSound(names[(i+direction+names.length)%names.length]);}
document.querySelectorAll("[data-sound-filter]").forEach(btn=>btn.onclick=()=>{
 const category=btn.dataset.soundFilter;document.querySelectorAll("[data-sound-filter]").forEach(b=>{b.classList.toggle("active",b===btn);b.setAttribute("aria-pressed",String(b===btn));});
 document.querySelectorAll("[data-sound]").forEach(b=>{b.hidden=category!=="all"&&!b.dataset.category.split(" ").includes(category);});
});
$("prevSound").onclick=()=>stepSound(-1);
$("nextSound").onclick=()=>stepSound(1);
function updateSoundSuggestion(){const suggest={sad:"Try soft rain or meditation drone if you find them comforting.",angry:"Try ocean drift or breathing waves if you prefer a pause.",fearful:"Try forest breeze or gentle stream if they feel comfortable.",happy:"Quiet tones or meditation drone can accompany a peaceful moment.",neutral:"Try study room or pink noise for a steady background.",surprised:"Try gentle stream if you want a quiet pause.",disgusted:"Try a soft rain texture if you want a change of atmosphere."};$("soundSuggestion").textContent=suggest[lastMood]||"Choose any sound you find comfortable.";}
let breathTimer=null, inhale=false;
function breathStep(){inhale=!inhale;$("breathCircle").classList.toggle("inhale",inhale);$("breathText").textContent=inhale?"Inhale gently":"Exhale slowly";}
$("breathToggle").onclick=()=>{if(breathTimer){clearInterval(breathTimer);breathTimer=null;inhale=false;$("breathCircle").classList.remove("inhale");$("breathText").textContent="Ready";$("breathToggle").textContent="Start breathing guide";}else{breathStep();breathTimer=setInterval(breathStep,4000);$("breathToggle").textContent="Stop breathing guide";}};
window.addEventListener("pagehide",()=>{stopCamera();stopSound();clearInterval(chatTimer);clearInterval(breathTimer);});
let calendarMonth=new Date();calendarMonth.setDate(1);
let calendarItems=[];
const moodEmoji={happy:"😊",sad:"😔",angry:"😠",fearful:"😟",disgusted:"😖",surprised:"😮",neutral:"😌"};
function localKey(d){return [d.getFullYear(),d.getMonth()+1,d.getDate()].join("-");}
function renderCalendar(){
  const grid=$("moodCalendar");grid.replaceChildren();
  const y=calendarMonth.getFullYear(), m=calendarMonth.getMonth(), today=localKey(new Date());
  $("calendarMonth").textContent=calendarMonth.toLocaleDateString(undefined,{month:"long",year:"numeric"});
  ["S","M","T","W","T","F","S"].forEach(d=>grid.append(el("span",d,"weekday")));
  const latest=new Map();
  calendarItems.forEach(item=>{const key=localKey(new Date(item.created_at));if(!latest.has(key))latest.set(key,item.mood);});
  for(let i=0;i<new Date(y,m,1).getDay();i++)grid.append(el("span","","day blank"));
  const days=new Date(y,m+1,0).getDate();
  let logged=0;
  for(let d=1;d<=days;d++){const date=new Date(y,m,d), key=localKey(date), mood=latest.get(key), cell=el("div",undefined,"day"+(key===today?" today":"")+(mood?" logged":""));
    cell.append(el("small",String(d)),el("span",moodEmoji[mood]||"·","day-mood"));
    cell.title=date.toLocaleDateString()+(mood?" — "+mood:" — No recorded mood");if(mood)logged++;grid.append(cell);}
  $("calendarNote").textContent=user?logged+" day"+(logged===1?"":"s")+" shown · latest 40 saved check-ins":"Sign in to see your saved moods.";
}
async function loadCalendar(){
  calendarItems=[];renderCalendar();if(!user)return;const uid=user._id;
  try{const result=await api("moods");if(user?._id!==uid)return;calendarItems=result.items;renderCalendar();}catch(e){if(user?._id===uid)$("calendarNote").textContent="Could not load saved moods.";}
}
$("prevMonth").onclick=()=>{calendarMonth.setMonth(calendarMonth.getMonth()-1);renderCalendar();};
$("nextMonth").onclick=()=>{calendarMonth.setMonth(calendarMonth.getMonth()+1);renderCalendar();};
document.querySelectorAll("[data-quick-mood]").forEach(btn=>btn.onclick=()=>{go("scan");selectedMood=btn.dataset.quickMood;renderMoodPicker();});
renderCalendar();
renderMoodPicker();
api("me").then(result=>setUser(result.user)).catch(()=>setUser(null));
