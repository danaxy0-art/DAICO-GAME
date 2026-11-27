'use strict';
const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => [...document.querySelectorAll(selector)];
const canvas = $('#scene');
const ctx = canvas.getContext('2d');
ctx.imageSmoothingEnabled = false;
const assets = {};
const state = {
  screen: 'select', character: 'f', tourStart: 0, tourElapsed: 0, sound: false,
  completed: [], scores: {}, task: null, choices: {}, changed: false
};
let audioContext;
let lastFootstep = -1;
let lastRenderTime = null;
let pendingTimer;
const heldDirections=new Set();
const player={world:'front',x:232,y:247,face:'back',distance:0,zoom:0};
let interactionReady=false;
const tasks = [
  {id:'web', name:'ابنِ صفحة الفعالية', description:'ركّب محتوى الصفحة بالشكل اللي تحبه.', icon:'</>', field:'تطوير الويب', english:'Web Development'},
  {id:'ux', name:'صمّم رحلة الزائر', description:'رتّب كيف تبدأ تجربة التسجيل.', icon:'▣', field:'تجربة المستخدم', english:'UI / UX'},
  {id:'ai', name:'جهّز مساعدًا ذكيًا', description:'اختَر كيف يساعد زوّار DAICO.', icon:'✧', field:'الذكاء الاصطناعي', english:'AI'},
  {id:'data', name:'استكشف بيانات الزوار', description:'اختَر وش تحب تكتشف من الأرقام.', icon:'▥', field:'علم البيانات', english:'Data Science'},
  {id:'gaming', name:'جرّب مختبر الألعاب', description:'اختَر حركة وجرّبها بنفسك.', icon:'⊞', field:'تطوير الألعاب', english:'Game Development'},
  {id:'coding', name:'ركّب خطوات الحركة', description:'ابنِ تسلسل أوامر وشوف النتيجة.', icon:'{ }', field:'البرمجة', english:'Coding'},
  {id:'software', name:'وصّل أجزاء النظام', description:'صمّم كيف ينتقل طلب التسجيل.', icon:'⌘', field:'هندسة البرمجيات', english:'Software Engineering'}
];
function clamp(v) { return Math.max(0, Math.min(1, v)); }
function smooth(v) { v=clamp(v); return v*v*(3-2*v); }
function lerp(a,b,t) { return a+(b-a)*t; }
function element(tag, className, text) {
  const el=document.createElement(tag);
  if (className) el.className=className;
  if (text !== undefined) el.textContent=text;
  return el;
}
function tone(freq=520, length=.08, gain=.025) {
  if (!state.sound) return;
  audioContext ||= new (window.AudioContext || window.webkitAudioContext)();
  if (audioContext.state==='suspended') audioContext.resume();
  const o=audioContext.createOscillator(), volume=audioContext.createGain();
  o.frequency.value=freq;
  o.type='sine';
  volume.gain.setValueAtTime(gain,audioContext.currentTime);
  volume.gain.exponentialRampToValueAtTime(.001,audioContext.currentTime+length);
  o.connect(volume); volume.connect(audioContext.destination); o.start();
  o.stop(audioContext.currentTime+length);
}
function loadAsset(key,url) {
  return new Promise((resolve,reject)=>{
    const img=new Image();
    img.onload=()=>{assets[key]=img;resolve();};
    img.onerror=()=>reject(new Error('تعذّر تحميل '+url));
    img.src=url;
  });
}
async function prepare() {
  const jobs=['front','hall','room','logo','seated-f','seated-m'].map(k=>loadAsset(k,'assets/'+k+'.png'));
  for (const who of ['m','f']) {
    for (const face of ['front','right','left','back']) {
      for (let p=0;p<12;p++) jobs.push(loadAsset(who+'-'+face+'-'+p,'assets/'+who+'-'+face+'-'+p+'.png'));
      jobs.push(loadAsset(who+'-'+face+'-seat','assets/'+who+'-'+face+'-seat.png'));
    }
  }
  $$('.character').forEach(b=>b.disabled=true);
  try {
    await Promise.all(jobs);
    $('#loading').textContent='جاهز، اختر شخصيتك';
    $$('.character').forEach(b=>b.disabled=false);
  } catch(error) {
    $('#loading').replaceChildren(element('span','', 'تعذّر تحميل المقر. '));
    const retry=element('button','subtle','أعد المحاولة');
    retry.onclick=prepare;
    $('#loading').append(retry);
  }
}
function setScreen(name) {
  clearTimeout(pendingTimer);
  state.screen=name;
  heldDirections.clear();
  $$('.direction-pad button').forEach(b=>b.classList.remove('held'));
  document.body.classList.toggle('exploring',name==='tour');
  const ids={select:'selection', terminal:'terminal', picker:'lab', task:'lab', results:'results'};
  for (const id of ['selection','terminal','lab','results']) $('#'+id).hidden=ids[name]!==id;
  $('#tour-controls').hidden=name!=='tour';
  $('#status').textContent='';
  if (name==='terminal') tone(784,.14);
}
function drawBackground(key) {
  if (assets[key]) ctx.drawImage(assets[key],0,0,480,270);
}
function person(x,y,height,face='back',phase=0,seated=false) {
  const image=assets[state.character+'-'+face+'-'+(seated?'seat':phase%12)];
  if (!image) return;
  const h=height*(image.height/(seated?100:160)), w=h*image.width/image.height;
  if (!seated) {
    ctx.fillStyle='#132a3544';
    ctx.beginPath();ctx.ellipse(x,y+1,w*.28,2.2,0,0,Math.PI*2);ctx.fill();
  }
  ctx.drawImage(image,x-w/2,y-height-2,w,h);
}
function zoomTo(x,y,scale,draw) {
  ctx.save();
  ctx.translate(240-x*scale,135-y*scale);ctx.scale(scale,scale);
  draw();ctx.restore();
}
function office(seated=false, x=150, y=226, height=76, phase=0) {
  if(seated){
    drawBackground('seated-'+state.character);
    // The seated artwork already contains the character in front of the screen.
    if(assets.logo)ctx.drawImage(assets.logo,122,148,10,16);
    ctx.fillStyle='#ecf6fa';ctx.textAlign='center';ctx.font='bold 4px Arial';
    ctx.fillText('DAICO',175,158);
  } else {
    drawBackground('room');
    person(x,y,height,'back',phase);
  }
}
function inPolygon(x,y,points) {
  let inside=false;
  for(let i=0,j=points.length-1;i<points.length;j=i++){
    const [xi,yi]=points[i], [xj,yj]=points[j];
    if(((yi>y)!==(yj>y))&&(x<(xj-xi)*(y-yi)/(yj-yi)+xi)) inside=!inside;
  }
  return inside;
}
function canWalk(x,y) {
  if(player.world==='front') return x>=30&&x<=460&&y>=181&&y<=265;
  if(player.world==='hall') return inPolygon(x,y,[[202,269],[470,269],[292,150],[242,150]]);
  if(player.world==='room'){
    const aisle=inPolygon(x,y,[[211,157],[283,157],[329,269],[191,269]]);
    const nearDesks=x>=80&&x<=426&&y>=242&&y<=269;
    return aisle||nearDesks;
  }
  return false;
}
function targetInfo(){
  if(player.world==='front') return {x:405,y:186,radius:34,label:'ادخل الباب',hint:'تحرّك إلى الباب الزجاجي'};
  if(player.world==='hall') return {x:280,y:163,radius:25,label:'ادخل القاعة',hint:'تحرّك يسار ثم تابع لنهاية الممر'};
  if(player.world==='room') return {x:193,y:248,radius:26,label:'اجلس على الكرسي',hint:'اقترب من الكرسي عند الجهاز الأمامي'};
  if(player.world==='seated') return {x:150,y:226,radius:1000,label:'افتح الشاشة',hint:'مكانك جاهز، افتح الشاشة لتبدأ'};
  return null;
}
function updatePlayer(delta){
  if($('#reset-dialog').open||document.hidden) return false;
  let dx=Number(heldDirections.has('right'))-Number(heldDirections.has('left'));
  let dy=Number(heldDirections.has('down'))-Number(heldDirections.has('up'));
  if(!dx&&!dy) return false;
  const length=Math.hypot(dx,dy);
  const speed=player.world==='hall'?55:76;
  dx=dx/length*speed*delta;dy=dy/length*speed*delta;
  const beforeX=player.x,beforeY=player.y;
  if(canWalk(player.x+dx,player.y)) player.x+=dx;
  if(canWalk(player.x,player.y+dy)) player.y+=dy;
  const travelled=Math.hypot(player.x-beforeX,player.y-beforeY);
  if(travelled<.001) return false;
  player.face=Math.abs(dx)>Math.abs(dy)*.6?(dx>0?'right':'left'):(dy<0?'back':'front');
  player.distance+=travelled;
  const foot=Math.floor(player.distance/17);
  if(foot!==lastFootstep){lastFootstep=foot;tone(115,.065,.012);}
  return true;
}
function interact(){
  if(state.screen!=='tour'||!interactionReady||$('#reset-dialog').open) return;
  heldDirections.clear();
  if(player.world==='front'){
    Object.assign(player,{world:'hall',x:263,y:260,face:'left',distance:0});
  } else if(player.world==='hall'){
    Object.assign(player,{world:'room',x:267,y:265,face:'back',distance:0});
  } else if(player.world==='room'){
    player.world='seated';tone(300,.1);
  } else if(player.world==='seated'){
    player.world='zoom';player.zoom=0;tone(650,.1);
  }
  interactionReady=false;
}
function renderTour(delta){
  const moving=updatePlayer(delta);
  const phase=moving?Math.floor(player.distance/4)%12:0;
  if(player.world==='front'){
    drawBackground('front');
    const height=lerp(66,108,clamp((player.y-181)/84));
    person(player.x,player.y,height,player.face,phase);
  } else if(player.world==='hall'){
    drawBackground('hall');
    const height=lerp(41,115,clamp((player.y-150)/119));
    person(player.x,player.y,height,player.face,phase);
  } else if(player.world==='room'){
    drawBackground('room');
    person(player.x,player.y,lerp(56,143,clamp((player.y-157)/112)),player.face,phase);
  } else if(player.world==='seated'){
    office(true);
  } else if(player.world==='zoom'){
    player.zoom+=delta;
    const u=smooth(player.zoom/1.6);
    zoomTo(lerp(240,150,u),lerp(135,157,u),lerp(1,7.3,u),()=>office(true));
    if(player.zoom>=1.6){setScreen('terminal');return;}
  }
  const target=targetInfo();
  interactionReady=!!target&&Math.hypot(player.x-target.x,player.y-target.y)<=target.radius;
  const button=$('#interact');
  button.disabled=!interactionReady;
  button.textContent=target?(interactionReady?target.label:(player.world==='room'?'اقترب من الكرسي':player.world==='hall'?'تابع للممر':'اقترب من الباب')):'جارٍ فتح الشاشة';
  $('#status').textContent=target?.hint||'';
  if(target&&player.world!=='seated'){
    ctx.strokeStyle=interactionReady?'#52bd87':'#faa434';
    ctx.lineWidth=1.5;
    ctx.beginPath();ctx.ellipse(target.x,target.y,11,3.5,0,0,Math.PI*2);ctx.stroke();
  }
}
function render(now) {
  const delta=lastRenderTime===null?0:Math.min(Math.max((now-lastRenderTime)/1000,0),.05);
  lastRenderTime=now;
  ctx.setTransform(2,0,0,2,0,0);ctx.clearRect(0,0,480,270);
  if (state.screen==='tour') {
    renderTour(delta);
  }
  else if (state.screen==='select') drawBackground('front');
  else if (state.screen==='terminal') office(true);
  else {
    ctx.fillStyle='#082332';ctx.fillRect(0,0,480,270);
    ctx.strokeStyle='#123c50';ctx.lineWidth=.5;
    for(let x=0;x<480;x+=24){ctx.beginPath();ctx.moveTo(x,0);ctx.lineTo(x,270);ctx.stroke();}
    for(let y=0;y<270;y+=24){ctx.beginPath();ctx.moveTo(0,y);ctx.lineTo(480,y);ctx.stroke();}
  }
  requestAnimationFrame(render);
}
function startTour(who) {
  state.character=who;state.tourStart=performance.now();state.tourElapsed=0;lastRenderTime=null;lastFootstep=-1;tone();
  Object.assign(player,{world:'front',x:232,y:247,face:'back',distance:0,zoom:0});
  setScreen('tour');
}
$$('.character').forEach(b=>b.onclick=()=>startTour(b.dataset.character));
$('#interact').onclick=interact;
$('#sound').onclick=()=>{
  state.sound=!state.sound;
  $('#sound').textContent=state.sound?'الصوت مفعّل':'الصوت مغلق';
  $('#sound').setAttribute('aria-label',state.sound?'إغلاق الصوت':'تشغيل الصوت');
  tone();
};
function progress() {
  $$('.progress i').forEach((el,i)=>el.classList.toggle('done',i<Math.min(state.completed.length,3)));
  $('#progress-label').textContent=Math.min(state.completed.length,3).toLocaleString('ar-SA')+' من ٣';
}
function picker() {
  setScreen('picker');progress();
  $('#lab-title').textContent='وش تحب تجرّب؟';
  $('#task-picker').hidden=false;$('#task-body').hidden=true;$('#task-footer').hidden=true;
  const root=$('#task-picker');root.replaceChildren();
  tasks.forEach(task=>{
    const done=state.completed.includes(task.id);
    const b=element('button','task-card'+(done?' done':''));b.disabled=done;
    b.append(element('span','task-icon',task.icon),element('h2','',task.name),element('p','',task.description));
    b.onclick=()=>openTask(task.id);root.append(b);
  });
  $('#lab-title').focus({preventScroll:true});
}
$('#begin').onclick=picker;
function choiceButtons(items,onChoose,selected) {
  const list=element('div','choice-list');
  items.forEach(item=>{
    const b=element('button','choice'+(selected===item.id?' selected':''),item.label);
    b.onclick=()=>{
      [...list.children].forEach(x=>x.classList.remove('selected'));b.classList.add('selected');
      tone(440);onChoose(item.id);
    };
    list.append(b);
  });
  return list;
}
function changed(message='تم تحديث تجربتك') {
  state.changed=true;
  $('#complete').disabled=false;
  const feedback=$('#task-body .feedback');
  if (feedback) feedback.textContent=message;
}
function openTask(id) {
  setScreen('task');state.task=id;state.choices={};state.changed=false;
  $('#task-picker').hidden=true;$('#task-body').hidden=false;$('#task-footer').hidden=false;
  $('#complete').disabled=true;
  const task=tasks.find(x=>x.id===id);
  $('#lab-title').textContent=task.name;
  const body=$('#task-body');body.replaceChildren(element('p','task-description',task.description));
  const layout=element('div','demo-layout'), controls=element('div','controls-panel'), preview=element('div','preview-panel');
  layout.append(controls,preview);body.append(layout);
  const build={web:buildWeb,ux:buildUX,ai:buildAI,data:buildData,gaming:buildGaming,coding:buildCoding,software:buildSoftware};
  build[id](controls,preview);
  controls.append(element('div','feedback'));
}
function buildWeb(controls,preview) {
  state.choices.blocks=['hero'];
  controls.append(element('span','controls-label','أضف الأجزاء اللي تهمك في صفحة الفعالية'));
  controls.append(choiceButtons([
    {id:'details',label:'عن الفعالية'},{id:'speakers',label:'المتحدثون'},{id:'schedule',label:'الجدول'},{id:'register',label:'زر التسجيل'}
  ],id=>{
    if(!state.choices.blocks.includes(id)) state.choices.blocks.push(id);
    draw();changed('أضفت قسمًا جديدًا. تقدر تضيف أكثر من قسم.');
  }));
  controls.append(element('span','controls-label','لون الصفحة'));
  controls.append(choiceButtons([{id:'#068dc6',label:'أزرق'},{id:'#52bd87',label:'أخضر'},{id:'#faa434',label:'برتقالي'}],id=>{
    state.choices.color=id;draw();changed('تحدّث شكل صفحتك');
  }));
  const reset=element('button','subtle','أفرغ الصفحة');
  reset.style.marginTop='16px';reset.onclick=()=>{state.choices.blocks=['hero'];state.changed=false;$('#complete').disabled=true;draw();};controls.append(reset);
  function draw(){
    preview.replaceChildren(element('div','mini-site-header','DAICO • قهوة دايكو'));
    const hero=element('div','mini-hero','فكرة تبدأ بحوار');
    hero.style.borderColor=state.choices.color||'#068dc6';preview.append(hero);
    const content={details:'جلسة حوارية نستكشف فيها التقنية وتجارب العاملين فيها.',speakers:'ضيف اللقاء • تجربة من الميدان',schedule:'اللقاء، الأسئلة، ثم مساحة للتعارف',register:'سجّل اهتمامك'};
    state.choices.blocks.filter(x=>x!=='hero').forEach(x=>preview.append(element('div',x==='register'?'mini-cta':'mini-section',content[x])));
  }
  draw();
}
function buildUX(controls,preview) {
  state.choices.order=['بيانات الزائر','معلومات الفعالية','اختيار الجلسة','تأكيد التسجيل'];
  controls.append(element('span','controls-label','غيّر ترتيب الخطوات بالطريقة اللي تفضّلها'));
  const list=element('div','sortable');controls.append(list);
  function draw(){
    list.replaceChildren();preview.replaceChildren(element('h2','','رحلة الزائر'));
    state.choices.order.forEach((text,i)=>{
      const row=element('div','sort-row');row.append(element('span','',text));
      const move=element('div');
      for(const [direction,caption] of [[-1,'قدّم'],[1,'أخّر']]){
        const b=element('button','',caption);b.disabled=i+direction<0||i+direction>=state.choices.order.length;
        b.setAttribute('aria-label',caption+' '+text);b.onclick=()=>{
          const other=i+direction;
          [state.choices.order[i],state.choices.order[other]]=[state.choices.order[other],state.choices.order[i]];
          draw();changed('صار أول ما يشوفه الزائر: '+state.choices.order[0]);
        };move.append(b);
      }row.append(move);list.append(row);
      preview.append(element('div','mini-section',text));
    });
  }draw();
}
function buildAI(controls,preview) {
  controls.append(element('span','controls-label','وش تبي المساعد يسوي لزوار المقر؟'));
  controls.append(choiceButtons([{id:'explain',label:'يبسّط فكرة'},{id:'suggest',label:'يقترح تجربة'},{id:'plan',label:'يرتّب خطة تعلّم'}],id=>{
    state.choices.focus=id;
    preview.replaceChildren(element('h2','','مساعد DAICO'),element('div','chat-bubble',({explain:'وش يعني الذكاء الاصطناعي؟',suggest:'أحب أبني أشياء جديدة. وش أجرّب؟',plan:'ودي أبدأ في تطوير الويب.'})[id]));
    const answer={explain:'تخيّل نظامًا يتعلّم من أمثلة كثيرة، ويستخدم الأنماط عشان يساعدك في مهمة مثل تصنيف الصور.',suggest:'جرّب تركّب صفحة فعالية صغيرة، ثم طوّرها حسب تجربة أول زائر.',plan:'ابدأ بصفحة HTML، بعدها نسّقها باستخدام CSS، ثم جرّب تفاعلًا بسيطًا بـ JavaScript.'};
    preview.append(element('div','chat-bubble reply',answer[id]));
    changed('جرّبت أسلوبًا للمساعد. تقدر تقارن الخيارات.');
  }));
  preview.append(element('h2','','مساعد DAICO'),element('p','','اختَر دوره عشان تشوف مثالًا لرده.'));
  preview.append(element('small','','محاكاة محلية للمساعد'));
}
function buildData(controls,preview) {
  controls.append(element('span','controls-label','اختَر السؤال اللي يثير فضولك'));
  const data={
    subject:{title:'أي مجال يجذب الزوار؟',labels:['AI','ويب','تصميم'],values:[48,32,20]},
    format:{title:'أي نوع فعالية يفضّلون؟',labels:['ورشة','حوار','دورة'],values:[42,35,23]},
    time:{title:'متى يفضّلون الحضور؟',labels:['صباح','ظهر','مساء'],values:[22,27,51]}
  };
  controls.append(choiceButtons([{id:'subject',label:'المجالات'},{id:'format',label:'نوع الفعالية'},{id:'time',label:'وقت الحضور'}],id=>{
    state.choices.question=id;draw(id);changed('استكشفت زاوية جديدة من البيانات.');
  }));
  function draw(id){
    const d=data[id];preview.replaceChildren(element('h2','',d.title));
    const chart=element('div','chart');
    d.values.forEach((n,i)=>{
      const group=element('div','bar-group');group.append(element('span','',n+'٪'));
      const bar=element('div','bar');bar.style.height=(n*2)+'px';group.append(bar,element('span','',d.labels[i]));chart.append(group);
    });preview.append(chart,element('p','','بيانات توضيحية لزوار افتراضيين.'));
  }draw('subject');
}
function buildGaming(controls,preview) {
  controls.append(element('span','controls-label','اختَر الحركة اللي تبيها للعبة'));
  controls.append(choiceButtons([{id:'jump',label:'قفز'},{id:'dash',label:'اندفاع'},{id:'explore',label:'استكشاف'}],id=>{
    state.choices.mechanic=id;changed('جرّب الحركة بالزر المقابل.');
  }));
  preview.append(element('h2','','تجربة الحركة'));
  const field=element('div','playfield'), avatar=element('div','play-avatar');
  field.append(avatar,element('span','play-star','✦'),element('div','play-obstacle'));preview.append(field);
  const play=element('button','primary','جرّب الحركة');
  play.onclick=()=>{
    const id=state.choices.mechanic||'jump';state.choices.mechanic=id;
    play.disabled=true;avatar.style.transition='left 1.2s, bottom .35s';avatar.style.left='8%';avatar.style.bottom='0';
    requestAnimationFrame(()=>{
      avatar.style.left=id==='explore'?'38%':'78%';
      if(id==='jump') avatar.style.bottom='58px';
      if(id==='dash') avatar.style.transition='left .45s, bottom .2s';
    });
    setTimeout(()=>avatar.style.bottom='0',500);
    setTimeout(()=>{play.disabled=false;avatar.style.left='8%';},1400);
    tone(660,.1);changed('جرّبت حركة '+({jump:'القفز',dash:'الاندفاع',explore:'الاستكشاف'})[id]);
  };preview.append(play);
}
function buildCoding(controls,preview) {
  state.choices.commands=[];
  controls.append(element('span','controls-label','ركّب خطواتك، ثم شغّلها'));
  const sequence=element('div','code-blocks');
  controls.append(choiceButtons([{id:'move',label:'تقدّم'},{id:'jump',label:'اقفز'},{id:'pause',label:'انتظر'}],id=>{
    if(state.choices.commands.length>=6) return;
    state.choices.commands.push(id);draw();changed('أضفت أمرًا لتسلسل الحركة.');
  }),sequence);
  const clear=element('button','subtle','امسح الأوامر');clear.style.marginTop='12px';
  clear.onclick=()=>{state.choices.commands=[];state.changed=false;$('#complete').disabled=true;draw();};controls.append(clear);
  preview.append(element('h2','','نفّذ فكرتك'));
  const field=element('div','playfield'),avatar=element('div','play-avatar');field.append(avatar);preview.append(field);
  const run=element('button','primary','شغّل الأوامر');
  run.onclick=async()=>{
    if(!state.choices.commands.length){changed('أضف أمرًا أول عشان تشوف الحركة.');$('#complete').disabled=true;return;}
    run.disabled=true;avatar.style.left='8%';let x=8;
    const commands=[...state.choices.commands];
    for(const id of commands){
      if(state.task!=='coding'||state.screen!=='task') {run.disabled=false;return;}
      if(id==='move'){x=Math.min(x+13,82);avatar.style.left=x+'%';}
      if(id==='jump'){avatar.style.bottom='55px';setTimeout(()=>avatar.style.bottom='0',280);}
      tone(id==='jump'?700:350,.07);
      await new Promise(resolve=>setTimeout(resolve,550));
    }
    run.disabled=false;
    if(state.task==='coding'&&state.screen==='task') changed('خلص تشغيل تسلسلك.');
  };preview.append(run);
  function draw(){
    sequence.replaceChildren();
    state.choices.commands.forEach(id=>sequence.append(element('span','code-chip',({move:'تقدّم',jump:'اقفز',pause:'انتظر'})[id])));
  }
}
function buildSoftware(controls,preview) {
  controls.append(element('span','controls-label','اختَر كيف يستقبل النظام طلب الزائر'));
  const options={email:['طلب التسجيل','تحقّق من البيانات','إرسال تأكيد بالبريد'],review:['طلب التسجيل','مراجعة الفريق','إشعار القبول'],instant:['طلب التسجيل','حجز المقعد','عرض بطاقة الدخول']};
  controls.append(choiceButtons([{id:'email',label:'تأكيد بالبريد'},{id:'review',label:'مراجعة الفريق'},{id:'instant',label:'بطاقة فورية'}],id=>{
    state.choices.flow=id;draw(id);changed('صممت مسارًا لطلب التسجيل.');
  }));
  const flow=element('div','pipeline');preview.append(element('h2','','مسار الطلب'),flow);
  const test=element('button','primary','جرّب طلبًا');preview.append(test);
  test.onclick=async()=>{
    test.disabled=true;
    for(const part of [...flow.children]){
      if(state.task!=='software'||state.screen!=='task') {test.disabled=false;return;}
      part.classList.add('active');tone(470,.08);
      await new Promise(resolve=>setTimeout(resolve,500));
    }
    test.disabled=false;
    if(state.task==='software'&&state.screen==='task') changed('وصل الطلب لآخر مرحلة.');
  };
  function draw(id){flow.replaceChildren(...options[id].map(text=>element('span','',text)));}
  draw('email');
}
$('#back-tasks').onclick=picker;
$('#complete').onclick=()=>{
  if(!state.changed||state.completed.includes(state.task)) return;
  const id=state.task;
  state.scores[id]=(state.scores[id]||0)+3;
  if(id==='web'&&state.choices.color) state.scores.ux=(state.scores.ux||0)+1;
  if(id==='coding') state.scores.software=(state.scores.software||0)+1;
  if(id==='gaming'&&state.choices.mechanic==='explore') state.scores.ux=(state.scores.ux||0)+1;
  if(id==='software'&&state.choices.flow==='review') state.scores.data=(state.scores.data||0)+1;
  state.completed.push(id);tone(784,.17);
  if(state.completed.length>=3) results();else picker();
};
function results() {
  setScreen('results');
  const ranking=Object.entries(state.scores).sort((a,b)=>b[1]-a[1]).slice(0,3);
  const fields=ranking.map(([id])=>tasks.find(t=>t.id===id));
  $('#result-intro').textContent='من المهام اللي اخترتها، ظهر اهتمامك بـ '+fields.map(t=>t.field).join('، ')+'. تقدر تواصل التجربة وتكتشف مجالات ثانية.';
  const interests=$('#interest-list');interests.replaceChildren();
  ranking.forEach(([id,score])=>{
    const task=tasks.find(t=>t.id===id),row=element('div','interest-row');
    row.append(element('strong','',task.field));
    const meter=element('div','interest-meter'),fill=element('span');
    fill.style.width=(score/ranking[0][1]*100)+'%';meter.append(fill);row.append(meter);interests.append(row);
  });
  const types=['ورشة تدريبية','قهوة دايكو','دورة'];
  const topics={web:'ابنِ أول صفحة ويب',ux:'من فكرة إلى تجربة مستخدم',ai:'تجارب عملية مع الذكاء الاصطناعي',data:'اكتشف القصة وراء البيانات',gaming:'اصنع ميكانيكية لعبتك',coding:'خطواتك الأولى في البرمجة',software:'كيف نبني نظامًا قابلًا للتوسع؟'};
  const rec=$('#recommendations');rec.replaceChildren();
  fields.forEach((t,i)=>{
    const card=element('article','recommendation');
    card.append(element('small','',types[i]+' · مثال'),element('h3','',topics[t.id]),element('p','','مقترح مرتبط بتجربتك في '+t.field+'.'));
    rec.append(card);
  });
  $('#explore-more').hidden=state.completed.length>=tasks.length;
  window.scrollTo({top:0,behavior:'smooth'});
}
$('#explore-more').onclick=picker;
function askReset(){if(state.screen==='select')return;$('#reset-dialog').showModal();}
$('#home').onclick=askReset;$('#restart').onclick=askReset;
$('#cancel-reset').onclick=()=>$('#reset-dialog').close();
$('#confirm-reset').onclick=()=>{
  $('#reset-dialog').close();
  state.completed=[];state.scores={};state.task=null;state.choices={};state.changed=false;
  setScreen('select');window.scrollTo({top:0});
};
const keyDirections={ArrowUp:'up',KeyW:'up',ArrowDown:'down',KeyS:'down',ArrowLeft:'left',KeyA:'left',ArrowRight:'right',KeyD:'right'};
document.addEventListener('keydown',e=>{
  if(state.screen!=='tour'||$('#reset-dialog').open) return;
  if(keyDirections[e.code]){
    e.preventDefault();heldDirections.add(keyDirections[e.code]);
  }
  if(e.code==='KeyE'||e.code==='Enter'||e.code==='Space'){
    e.preventDefault();if(!e.repeat) interact();
  }
});
document.addEventListener('keyup',e=>{
  if(keyDirections[e.code]) heldDirections.delete(keyDirections[e.code]);
});
$$('[data-move]').forEach(button=>{
  const release=()=>{
    heldDirections.delete(button.dataset.move);button.classList.remove('held');
  };
  button.addEventListener('pointerdown',event=>{
    event.preventDefault();
    if(state.screen!=='tour')return;
    button.setPointerCapture(event.pointerId);
    heldDirections.add(button.dataset.move);button.classList.add('held');
  });
  button.addEventListener('pointerup',release);
  button.addEventListener('pointercancel',release);
  button.addEventListener('lostpointercapture',release);
  button.addEventListener('contextmenu',event=>event.preventDefault());
});
window.addEventListener('blur',()=>heldDirections.clear());
document.addEventListener('visibilitychange',()=>{
  if(document.hidden)heldDirections.clear();
});
prepare();requestAnimationFrame(render);
