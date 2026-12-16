/// <reference types="vite/client" />
import {useEffect,useRef} from 'react';
import {mountTetris} from './mine-tetris/game.mjs';
import board from './mine-tetris/board.html?raw';
import styles from './mine-tetris/style.css?raw';
import stone from './mine-tetris/stone.svg?inline';

// A local shadow tree keeps the game's styles isolated without iframe navigation.
export default function ConnectMineTetris(){
 const ref=useRef<HTMLDivElement>(null);
 useEffect(()=>{
  const host=ref.current!;
  const root=host.shadowRoot??host.attachShadow({mode:'open'});
  const style=document.createElement('style');
  style.textContent=styles.replace('url(stone.svg)',()=>`url("${stone}")`);
  const template=document.createElement('template');
  template.innerHTML=board;
  root.append(style,template.content.cloneNode(true));
  const fit=()=>{
   const height=host.clientHeight;
   const compact=height<=570;
   host.toggleAttribute('data-compact',compact);
   const overhead=compact?202:244;
   host.style.setProperty('--board-w',`${Math.min(host.clientWidth*.67,260,Math.max(78,(height-overhead)/2))}px`);
  };
  fit();
  const resize=new ResizeObserver(fit);
  resize.observe(host);
  const dispose=mountTetris(root);
  return ()=>{dispose();resize.disconnect();root.textContent='';};
 },[]);
 return <div ref={ref} className="connect-native-mine-tetris"/>;
}
