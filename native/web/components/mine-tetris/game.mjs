import {makeGame,SHAPES,W,H} from './engine.mjs';

export function mountTetris(root){
 const $=s=>root.querySelector(s), board=$('#board'),ctx=board.getContext('2d'),nctx=$('#next').getContext('2d');
 const reduce=matchMedia('(prefers-reduced-motion: reduce)').matches;
 const palette={I:['#555e6d','#78e7df','#3c8b96'],J:['#526178','#88aafa','#4b5cbe'],L:['#64554d','#ffe071','#c98e38'],O:['#69696f','#a8a8ae','#515157'],S:['#895933','#9bc950','#537c32'],T:['#5b5265','#d7a7ef','#8b56ae'],Z:['#604a53','#fb8a72','#bc414a']};
 const cells=new Map();
 for(const [id,p] of [...Object.entries(palette),['X',null]]){
  const c=document.createElement('canvas');c.width=c.height=24;const f=c.getContext('2d');
  const rect=(color,x,y,w,h)=>{f.fillStyle=color;f.fillRect(x,y,w,h);};
  if(id==='X'){
   rect('#8c2524',1,1,22,22);rect('#c13c36',2,2,20,20);
   for(let x=3;x<22;x+=5){rect('#f56d50',x,2,2,5);rect('#ee581f',x,16,2,5);}
   rect('#f6ddbc',2,8,20,8);rect('#ffefc8',2,8,20,1);
   const letters=[['111','010','010','010','010'],['101','111','111','111','101'],['111','010','010','010','010']];
   letters.forEach((l,i)=>l.forEach((r,y)=>[...r].forEach((a,x)=>{if(a==='1')rect('#442222',5+i*5+x,10+y,1,1);})));
  }else{
   rect('#272734',1,1,22,22);rect(p[0],2,2,20,20);
   for(let i=0;i<18;i++){const x=2+(i*29+id.charCodeAt(0))%18,y=2+(i*13)%18;rect(i%2?'#ffffff1d':'#06041338',x,y,2+(i%4),2+(i%3));}
   if(id==='S'){
    const dirt=['#a86d42','#633f26','#b37d50','#774c2e','#9b6036'];
    for(let i=0;i<30;i++)rect(dirt[i%dirt.length],2+(i*11)%18,8+(i*7)%12,2+i%2,2);
    rect(p[2],2,2,20,5);rect('#76a841',2,2,20,4);
    for(const [x,w,h] of [[3,2,3],[6,2,1],[9,3,2],[13,2,3],[17,2,1],[20,2,2]])rect(p[2],x,7,w,h);
    for(const x of [3,8,14,18])rect(p[1],x,3,3,2);
   }else if(id==='O'){
    for(const [x,y,w] of [[3,5,6],[13,7,7],[7,12,6],[15,16,5],[3,18,4]]){
     rect(p[2],x,y+2,w,2);rect('#89898f',x,y,w,2);rect(p[1],x,y,Math.ceil(w/2),1);
    }
   }else{
    for(const [x,y] of [[5,5],[14,6],[9,12],[16,16],[4,17]]){rect(p[2],x,y,4,4);rect(p[1],x,y,3,2);rect('#ffffff60',x,y,1,1);}
   }
  }
  rect('#ffffff3c',2,2,20,1);rect('#0008',2,21,20,1);cells.set(id,c);
 }
 let game=makeGame(),mode='ready',fall=0,last=0,particles=[],best=0,drag=null;
 try{best=Math.max(0,Number(localStorage.getItem('mine-demo-best-1'))||0);}catch{}
 const overlay=$('#overlay'),pause=$('#pause'),start=$('#start');
 let previewId;
 function preview(){
  if(previewId===game.next)return;previewId=game.next;
  nctx.clearRect(0,0,64,64);nctx.imageSmoothingEnabled=false;
  const m=SHAPES[game.next],s=15,x=(64-m[0].length*s)/2|0,y=(64-m.length*s)/2|0;
  m.forEach((r,ry)=>r.forEach((v,rx)=>{if(v)nctx.drawImage(cells.get(game.next),x+rx*s,y+ry*s,s,s);}));
 }
 function stats(){
  if(game.score>best){best=game.score;try{localStorage.setItem('mine-demo-best-1',String(best));}catch{}}
  $('#score').textContent=game.score;$('#lines').textContent=game.lines;$('#best').textContent=best;preview();
 }
 function tile(id,x,y){ctx.drawImage(cells.get(id),x*24,y*24);}
 function piece(p,ghost=false){
  p.m.forEach((r,y)=>r.forEach((a,x)=>{if(!a)return;const xx=p.x+x,yy=p.y+y;
   if(ghost){ctx.strokeStyle='#b8d5ed75';ctx.lineWidth=1;ctx.strokeRect(xx*24+3.5,yy*24+3.5,17,17);}
   else tile(p.id,xx,yy);
  }));
 }
 function paint(){
  ctx.fillStyle='#0e101d';ctx.fillRect(0,0,240,480);ctx.strokeStyle='#272439';ctx.lineWidth=1;ctx.beginPath();
  for(let i=1;i<W;i++){ctx.moveTo(i*24+.5,0);ctx.lineTo(i*24+.5,480);}
  for(let i=1;i<H;i++){ctx.moveTo(0,i*24+.5);ctx.lineTo(240,i*24+.5);}ctx.stroke();
  game.board.forEach((r,y)=>r.forEach((id,x)=>{if(id)tile(id,x,y);}));
  if(!game.over){if(mode!=='ready'&&game.ghost().y!==game.piece.y)piece(game.ghost(),true);piece(game.piece);}
  for(const p of particles){ctx.globalAlpha=p.life/420;ctx.fillStyle=p.color;ctx.fillRect(p.x|0,p.y|0,p.size,p.size);}ctx.globalAlpha=1;
 }
 function setMode(m){
  mode=m;drag=null;overlay.hidden=m==='playing';pause.disabled=m==='ready'||m==='over';pause.textContent=m==='paused'?'▶':'Ⅱ';pause.setAttribute('aria-label',m==='paused'?'Продолжить':'Пауза');
  if(m==='paused'){ $('#heading').textContent='Передышка';$('#subtitle').textContent='Фигуры подождут.';start.textContent='Продолжить';}
  if(m==='over'){ $('#heading').textContent='Шахта полна';$('#subtitle').textContent='Очки: '+game.score+'. Линии: '+game.lines+'.';start.textContent='Ещё раз';}
 }
 function after(){
  for(const {y,tiles} of game.cleared.splice(0)){
   if(reduce)continue;
   tiles.forEach((id,x)=>{for(let k=0;k<5;k++)particles.push({x:x*24+6+Math.random()*12,y:y*24+10,vx:(Math.random()-.5)*140,vy:-40-Math.random()*100,life:420,size:2+(Math.random()*4|0),color:palette[id]?.[1]||'#f26a51'});});
  }
  stats();if(game.over)setMode('over');paint();
 }
 function action(a){
  if(mode!=='playing')return;
  if(a==='left'||a==='right')game.move(a==='left'?-1:1,0);
  if(a==='rotate')game.rotate();
  if(a==='drop'){drag=null;game.drop();fall=0;}
  if(a==='down'){if(!game.step(true))drag=null;fall=0;}
  after();
 }
 function actStart(){
  if(mode==='paused'){fall=0;setMode('playing');return;}
  game=makeGame();fall=0;particles=[];setMode('playing');after();
 }
 start.addEventListener('click',actStart);
 pause.addEventListener('click',()=>{if(mode==='playing')setMode('paused');else if(mode==='paused')actStart();});
 const stops=[];
 for(const button of root.querySelectorAll('[data-action]')){
  button.addEventListener('click',()=>action(button.dataset.action));
  let timer,rep,held=false;
  if(button.dataset.action==='left'||button.dataset.action==='right'){
   button.addEventListener('pointerdown',()=>{held=false;timer=setTimeout(()=>{held=true;action(button.dataset.action);rep=setInterval(()=>action(button.dataset.action),80);},260);});
   const stop=()=>{clearTimeout(timer);clearInterval(rep);};stops.push(stop);
   for(const event of ['pointerup','pointercancel','pointerleave','lostpointercapture'])button.addEventListener(event,stop);
   button.addEventListener('click',e=>{if(held&&e.detail!==0){e.stopImmediatePropagation();held=false;}},true);
  }
 }
 // Dragging the field moves only the current piece. Vertical gestures never drop it.
 board.addEventListener('pointerdown',e=>{
  if(mode!=='playing'||!e.isPrimary||(e.pointerType!=='touch'&&e.pointerType!=='pen'))return;
  const cell=board.getBoundingClientRect().width/W;
  if(cell>0)drag={id:e.pointerId,x:e.clientX,y:e.clientY,anchor:e.clientX,cell,locked:false};
 });
 board.addEventListener('pointermove',e=>{
  const d=drag;
  if(!d||e.pointerId!==d.id||mode!=='playing')return;
  if(!d.locked){
   const x=Math.abs(e.clientX-d.x),y=Math.abs(e.clientY-d.y),slop=Math.min(7,d.cell*.45);
   if(y>=slop&&y>=x){drag=null;return;}
   if(x<slop||x<y*1.25)return;
   d.locked=true;
  }
  let steps=Math.trunc((e.clientX-d.anchor)/d.cell);
  const direction=Math.sign(steps);
  if(!steps)return;
  while(steps!==0){
   if(!game.move(direction,0)){d.anchor=e.clientX;break;}
   d.anchor+=direction*d.cell;steps-=direction;
  }
  paint();
 });
 for(const event of ['pointerup','pointercancel','lostpointercapture'])board.addEventListener(event,e=>{if(drag?.id===e.pointerId)drag=null;});
 const keydown=e=>{
  if(e.altKey||e.ctrlKey||e.metaKey)return;
  const keys={ArrowLeft:'left',ArrowRight:'right',ArrowUp:'rotate',ArrowDown:'down',' ':'drop'};
  if(keys[e.key]&&mode==='playing'&&!(e.key===' '&&root.activeElement?.tagName==='BUTTON')){
   e.preventDefault();if(!e.repeat||keys[e.key]==='left'||keys[e.key]==='right'||keys[e.key]==='down')action(keys[e.key]);
  }else if(e.key==='Escape'||e.key.toLowerCase()==='p'){if(mode==='playing'||mode==='paused')pause.click();}
 };
 const pauseGame=()=>{if(mode==='playing')setMode('paused');};
 const visibility=()=>{if(document.hidden)pauseGame();};
 const lifecycle=e=>{if(e.detail!=='active')pauseGame();};
 root.addEventListener('keydown',keydown);
 document.addEventListener('visibilitychange',visibility);
 window.addEventListener('connect:native-lifecycle',lifecycle);
 let raf;
 function loop(now){
  const dt=Math.min(70,now-(last||now));last=now;
  if(mode==='playing'){
   fall+=dt;const delay=Math.max(165,780-Math.floor(game.lines/5)*65);
   if(fall>=delay){fall-=delay;if(!game.step())drag=null;after();}
  }
  if(particles.length){particles=particles.filter(p=>p.life>dt);for(const p of particles){p.life-=dt;p.x+=p.vx*dt/1000;p.y+=p.vy*dt/1000;p.vy+=480*dt/1000;}paint();}
  raf=requestAnimationFrame(loop);
 }
 stats();paint();start.disabled=false;raf=requestAnimationFrame(loop);
 return ()=>{
  cancelAnimationFrame(raf);
  for(const stop of stops)stop();
  root.removeEventListener('keydown',keydown);
  document.removeEventListener('visibilitychange',visibility);
  window.removeEventListener('connect:native-lifecycle',lifecycle);
 };
}
