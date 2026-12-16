export const W=10,H=20;
export const SHAPES={
 I:[[1,1,1,1]], J:[[1,0,0],[1,1,1]], L:[[0,0,1],[1,1,1]], O:[[1,1],[1,1]],
 S:[[0,1,1],[1,1,0]], T:[[1,1,1],[0,1,0]], Z:[[1,1,0],[0,1,1]], X:[[1]]
};
export const row=()=>Array(W).fill('');
export function makeGame(random=Math.random){
 const game={board:Array.from({length:H},row),score:0,lines:0,over:false,bag:[],next:null,piece:null,cleared:[]};
 function draw(){
  if(!game.bag.length){
   const bag=Object.keys(SHAPES).filter(k=>k!=='X');
   for(let i=bag.length-1;i>0;i--){const j=Math.floor(random()*(i+1));[bag[i],bag[j]]=[bag[j],bag[i]];}
   bag.splice(3,0,'X'); game.bag=bag;
  }
  return game.bag.shift();
 }
 game.next=draw();
 function spawn(){
  const id=game.next, m=SHAPES[id]; game.next=draw();
  game.piece={id,m,x:Math.floor((W-m[0].length)/2),y:0};game.over=collides(game.piece);
 }
 function collides(p){
  return p.m.some((r,y)=>r.some((v,x)=>v&&(p.x+x<0||p.x+x>=W||p.y+y>=H||(p.y+y>=0&&!!game.board[p.y+y][p.x+x]))));
 }
 function move(dx,dy){
  if(game.over)return false;
  const p={...game.piece,x:game.piece.x+dx,y:game.piece.y+dy};
  if(collides(p))return false;
  game.piece=p;return true;
 }
 function rotate(){
  if(game.over||game.piece.id==='X'||game.piece.id==='O')return false;
  const cur=game.piece, m=cur.m[0].map((_,x)=>cur.m.map(r=>r[x]).reverse());
  for(const [dx,dy] of [[0,0],[-1,0],[1,0],[-2,0],[2,0],[0,-1],[0,-2]]){
   const p={...cur,m,x:cur.x+dx,y:cur.y+dy};
   if(p.y>=0&&!collides(p)){game.piece=p;return true;}
  }
  return false;
 }
 function lock(){
  const p=game.piece;
  p.m.forEach((r,y)=>r.forEach((a,x)=>{if(a)game.board[p.y+y][p.x+x]=p.id;}));
  game.cleared=game.board.flatMap((r,y)=>r.every(Boolean)?[{y,tiles:r.slice()}]:[]);
  if(game.cleared.length){
   const count=game.cleared.length;
   game.board=game.board.filter(r=>!r.every(Boolean));
   while(game.board.length<H)game.board.unshift(row());
   game.score+=([0,100,300,500,800][count]??800)*(1+Math.floor(game.lines/8));
   game.lines+=count;
  }
  spawn();return game.cleared;
 }
 function step(soft=false){if(game.over)return false;if(move(0,1)){if(soft)game.score++;return true;}lock();return false;}
 function drop(){if(game.over)return;while(move(0,1))game.score+=2;lock();}
 function ghost(){let p={...game.piece};while(!collides({...p,y:p.y+1}))p.y++;return p;}
 spawn();return Object.assign(game,{move,rotate,step,drop,ghost});
}
