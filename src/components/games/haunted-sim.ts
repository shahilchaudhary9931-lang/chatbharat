// Game rules ported from the "haunted-heist-escape" repository (src/game/sim/runner.ts), unchanged.
export type Phase = 'menu' | 'intro' | 'running' | 'paused' | 'caught' | 'over';
export type Action = 'left' | 'right' | 'jump' | 'slide';
export type Power = 'magnet' | 'shield' | 'boost' | 'bonus';
export type ItemKind = 'coin' | 'gift' | 'log' | 'cart' | 'stone' | 'gate' | 'pit';
export interface Item { id: number; lane: number; z: number; kind: ItemKind; taken: boolean }
export interface Run { phase: Phase; time: number; distance: number; coins: number; score: number; lane: number; x: number; y: number; vy: number; slide: number; speed: number; danger: number; invincible: number; power: Power | null; powerTime: number; items: Item[]; nextRow: number; id: number; shake: number; events: string[] }
export const JUMP_VELOCITY = 9;
export const GRAVITY = 23;
export const LANE_WIDTH = 2.5;
export function freshRun(phase: Phase = 'menu'): Run { return { phase, time: 0, distance: 0, coins: 0, score: 0, lane: 0, x: 0, y: 0, vy: 0, slide: 0, speed: 12, danger: 0, invincible: 0, power: null, powerTime: 0, items: [], nextRow: 35, id: 0, shake: 0, events: [] }; }
export function act(s: Run, a: Action) {
 if (s.phase !== 'running') return;
 if(a === 'left') s.lane = Math.max(-1,s.lane-1);
 if(a === 'right') s.lane = Math.min(1,s.lane+1);
 if(a === 'jump' && s.y <= 0.01) { s.vy = JUMP_VELOCITY; s.slide=0; s.events.push('jump'); }
 if(a === 'slide' && s.y <= 0.01) { s.slide=0.85; s.events.push('slide'); }
}
export function grant(s: Run, power: Power) { if(power==='bonus') s.coins+=25; else { s.power=power; s.powerTime=power==='boost'?6:10; } s.events.push('gift'); }
export function avoided(s: Run, kind: ItemKind) { return kind==='gate' ? s.slide>0 : kind==='log'||kind==='pit' ? s.y>0.8 : false; }
export function step(s: Run, delta: number, random: () => number = Math.random) {
 const dt=Math.min(delta,0.05); if(s.phase==='paused'||s.phase==='over'||s.phase==='menu')return;
 s.time+=dt;
 if(s.phase==='intro') { if(s.time>=9) {s.phase='running';s.time=0;} return; }
 if(s.phase==='caught') { if(s.time>2.6)s.phase='over';return; }
 s.speed=Math.min(24,12+s.distance/180)+(s.power==='boost'?6:0); s.distance+=s.speed*dt; s.score=Math.floor(s.distance*10+s.coins*50);
 s.x+=(s.lane*LANE_WIDTH-s.x)*(1-Math.exp(-14*dt));
 s.vy-=GRAVITY*dt; s.y=Math.max(0,s.y+s.vy*dt); if(s.y===0)s.vy=0;
 s.slide=Math.max(0,s.slide-dt);s.invincible=Math.max(0,s.invincible-dt);s.shake=Math.max(0,s.shake-dt); s.danger=Math.max(0,s.danger-dt*0.04);
 s.powerTime=Math.max(0,s.powerTime-dt);if(s.powerTime===0)s.power=null;
 while(s.nextRow<s.distance+110) {
  const row=s.nextRow;const lane=Math.floor(random()*3)-1;
  const kinds: ItemKind[]=['log','stone','gate','cart','pit']; const kind=kinds[Math.floor(random()*kinds.length)]??'log';
  s.items.push({id:s.id++,lane,z:row,kind,taken:false});
  const coinLane=lane===1?0:1;
  for(let i=0;i<5;i++)s.items.push({id:s.id++,lane:coinLane,z:row+3+i*2,kind:'coin',taken:false});
  if(Math.floor(row/22)%4===2)s.items.push({id:s.id++,lane:-1,z:row+12,kind:'gift',taken:false});
  s.nextRow+=Math.max(19,27-s.distance/500);
 }
 for(const item of s.items) {
  const z=item.z-s.distance;
  if(item.taken||Math.abs(z)>0.8)continue;
  const near=Math.abs(s.x-item.lane*LANE_WIDTH)<0.9;
  if(item.kind==='coin') {if((near&&s.y<2.4)||s.power==='magnet'){item.taken=true;s.coins++;s.events.push('coin');} }
  else if(item.kind==='gift'){if(near){item.taken=true;const powers:Power[]=['magnet','shield','boost','bonus'];grant(s,powers[Math.floor(random()*4)]??'shield');}}
  else if(near&&!avoided(s,item.kind)&&s.invincible<=0){item.taken=true;
   if(s.power==='shield'){s.power=null;s.powerTime=0;s.invincible=1;s.events.push('shield');}
   else if(s.power!=='boost'){s.danger+=0.65;s.invincible=1.5;s.shake=0.45;s.events.push('hit');if(s.danger>=1){s.phase='caught';s.time=0;s.events.push('caught');}}
  }
 }
 s.items=s.items.filter(i=>i.z>s.distance-15);
}
export function gesture(dx:number,dy:number):Action|null { if(Math.max(Math.abs(dx),Math.abs(dy))<25)return null;return Math.abs(dx)>Math.abs(dy)?dx>0?'right':'left':dy<0?'jump':'slide'; }
