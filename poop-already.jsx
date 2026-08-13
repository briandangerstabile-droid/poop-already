import { useEffect, useRef, useState } from "react";

// ── Layout (pixel-based, block=800x800) ──────────────────────────────────────
const BLOCK=800, ROAD1_END=80, PARK1_END=120, WALK1_END=160, LAWN_END=640, WALK2_END=680, PARK2_END=720;
const HOUSE1_START=240, HOUSE1_END=380, HOUSE2_START=420, HOUSE2_END=560;
const PLAYER_SIZE=14, DOG_SIZE=8, LEASH_MAX=80;
const FOV_ANGLE=Math.PI/2.5, FOV_DIST=293, FOV_RAYS=120;
const ENEMY_SIZE=PLAYER_SIZE, ENEMY_SPEED=55;
const BH_FILL_RATE=1/20, BH_DRAIN_FAST=1/0.6, PROXIMITY_LOCK=PLAYER_SIZE*5;
const TOTAL_W=BLOCK*3, TOTAL_H=BLOCK*3;
const SW_A=140, SW_B=660; // sidewalk centers
const DIRS=[[1,0],[0,1],[-1,0],[0,-1]];

// ── Zone detection ────────────────────────────────────────────────────────────
function zoneAt(wx,wy){
  const bx=((wx%BLOCK)+BLOCK)%BLOCK, by=((wy%BLOCK)+BLOCK)%BLOCK;
  let zx,zy;
  if(bx<ROAD1_END||bx>=PARK2_END)zx='road';
  else if(bx<PARK1_END||bx>=WALK2_END)zx='park';
  else if(bx<WALK1_END||bx>=LAWN_END)zx='walk';
  else zx='lawn';
  if(by<ROAD1_END||by>=PARK2_END)zy='road';
  else if(by<PARK1_END||by>=WALK2_END)zy='park';
  else if(by<WALK1_END||by>=LAWN_END)zy='walk';
  else zy='lawn';
  if(zx==='road'||zy==='road')return'road';
  if(zx==='park'||zy==='park')return'park';
  if(zx==='walk'||zy==='walk')return'walk';
  const hx=(bx>=HOUSE1_START&&bx<HOUSE1_END)||(bx>=HOUSE2_START&&bx<HOUSE2_END);
  const hy=(by>=HOUSE1_START&&by<HOUSE1_END)||(by>=HOUSE2_START&&by<HOUSE2_END);
  if(hx&&hy)return'house';
  return'lawn';
}
function isGreen(wx,wy){const z=zoneAt(wx,wy);return z==='lawn'||z==='park';}
// Like isGreen but with a 10px inset buffer — avoids zone edges
function isGreenSafe(wx,wy){
  const B=10;
  return isGreen(wx,wy)
    && isGreen(wx-B,wy) && isGreen(wx+B,wy)
    && isGreen(wx,wy-B) && isGreen(wx,wy+B);
}
function isLawnSafe(wx,wy){
  const B=10;
  return isLawn(wx,wy)
    && isLawn(wx-B,wy) && isLawn(wx+B,wy)
    && isLawn(wx,wy-B) && isLawn(wx,wy+B);
}
function isLawn(wx,wy){return zoneAt(wx,wy)==='lawn';}

// Back yard: the cross-shaped gap between the four houses within the lawn area
function isBackyard(wx,wy){
  if(zoneAt(wx,wy)!=='lawn')return false;
  const bx=((wx%BLOCK)+BLOCK)%BLOCK, by=((wy%BLOCK)+BLOCK)%BLOCK;
  const inCrossX=(bx>=HOUSE1_END&&bx<HOUSE2_START); // 380-419
  const inCrossY=(by>=HOUSE1_END&&by<HOUSE2_START);
  const inLawnX=(bx>=WALK1_END&&bx<LAWN_END);
  const inLawnY=(by>=WALK1_END&&by<LAWN_END);
  return (inCrossX&&inLawnY)||(inCrossY&&inLawnX);
}

// ── House rects ───────────────────────────────────────────────────────────────
function nearbyHouseRects(cx,cy,range){
  const rects=[];
  const hStarts=[HOUSE1_START,HOUSE2_START], hSize=HOUSE1_END-HOUSE1_START;
  for(let bi=Math.floor((cx-range)/BLOCK)-1;bi<=Math.ceil((cx+range)/BLOCK)+1;bi++){
    for(let bj=Math.floor((cy-range)/BLOCK)-1;bj<=Math.ceil((cy+range)/BLOCK)+1;bj++){
      for(const hx of hStarts)for(const hy of hStarts)
        rects.push({x:bi*BLOCK+hx,y:bj*BLOCK+hy,w:hSize,h:hSize});
    }
  }
  return rects;
}

// ── Cars ──────────────────────────────────────────────────────────────────────
function generateCars(){
  const cars=[],GAP=4;
  for(let bi=0;bi<3;bi++){
    for(let bj=0;bj<3;bj++){
      const ox=bi*BLOCK,oy=bj*BLOCK;
      const carW=32,carH=52,noTopV=WALK1_END+carH+40,noBotV=LAWN_END-carH-40;
      for(let y=oy+noTopV;y+carH<=oy+noBotV;y+=70){
        if(Math.random()>0.45)continue;
        cars.push({x:ox+ROAD1_END-carW-GAP,y,w:carW,h:carH});
      }
      for(let y=oy+noTopV;y+carH<=oy+noBotV;y+=70){
        if(Math.random()>0.45)continue;
        cars.push({x:ox+PARK2_END+GAP,y,w:carW,h:carH});
      }
      const carW2=52,carH2=32,noLeftH=WALK1_END+carW2+40,noRightH=LAWN_END-carW2-40;
      for(let x=ox+noLeftH;x+carW2<=ox+noRightH;x+=70){
        if(Math.random()>0.45)continue;
        cars.push({x,y:oy+ROAD1_END-carH2-GAP,w:carW2,h:carH2});
      }
      for(let x=ox+noLeftH;x+carW2<=ox+noRightH;x+=70){
        if(Math.random()>0.45)continue;
        cars.push({x,y:oy+PARK2_END+GAP,w:carW2,h:carH2});
      }
    }
  }
  return cars;
}

// ── Enemy pathfinding helpers ─────────────────────────────────────────────────
function nextIntersection(ix,iy,dirIdx){
  const[ddx,ddy]=DIRS[dirIdx];
  if(ddx!==0){
    const bx=((ix%BLOCK)+BLOCK)%BLOCK,base=ix-bx;
    const cands=[];
    for(let k=-1;k<=1;k++){cands.push(base+k*BLOCK+SW_A);cands.push(base+k*BLOCK+SW_B);}
    let best=null,bestD=Infinity;
    for(const cx of cands){const d=(cx-ix)*ddx;if(d>0.5&&d<bestD){bestD=d;best=cx;}}
    return{x:best,y:iy};
  }else{
    const by=((iy%BLOCK)+BLOCK)%BLOCK,base=iy-by;
    const cands=[];
    for(let k=-1;k<=1;k++){cands.push(base+k*BLOCK+SW_A);cands.push(base+k*BLOCK+SW_B);}
    let best=null,bestD=Infinity;
    for(const cy of cands){const d=(cy-iy)*ddy;if(d>0.5&&d<bestD){bestD=d;best=cy;}}
    return{x:ix,y:best};
  }
}

function generateEnemies(count){
  const enemies=[],nodes=[];
  for(let bi=0;bi<3;bi++)for(let bj=0;bj<3;bj++)
    for(const sa of[SW_A,SW_B])for(const sb of[SW_A,SW_B])
      nodes.push({x:bi*BLOCK+sa,y:bj*BLOCK+sb});
  for(let i=nodes.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[nodes[i],nodes[j]]=[nodes[j],nodes[i]];}
  for(let i=0;i<count;i++){
    const n=nodes[i%nodes.length];
    const dirIdx=Math.floor(Math.random()*4);
    const next=nextIntersection(n.x,n.y,dirIdx);
    enemies.push({x:n.x,y:n.y,tx:next.x,ty:next.y,dirIdx});
  }
  return enemies;
}

// ── AABB helpers ──────────────────────────────────────────────────────────────
function clamp(v,lo,hi){return Math.max(lo,Math.min(hi,v));}
function circleVsRect(cx,cy,r,rx,ry,rw,rh){
  const nx=clamp(cx,rx,rx+rw),ny=clamp(cy,ry,ry+rh);
  return(cx-nx)**2+(cy-ny)**2<r*r;
}
function resolveCircleRect(cx,cy,r,rx,ry,rw,rh){
  const nx=clamp(cx,rx,rx+rw),ny=clamp(cy,ry,ry+rh);
  const dx=cx-nx,dy=cy-ny,d=Math.sqrt(dx*dx+dy*dy);
  if(!d||d>=r)return{x:cx,y:cy};
  return{x:cx+(dx/d)*(r-d),y:cy+(dy/d)*(r-d)};
}
function resolveEntity(cx,cy,r,rects,cars){
  let x=cx,y=cy;
  for(const rect of rects){if(circleVsRect(x,y,r,rect.x,rect.y,rect.w,rect.h)){const res=resolveCircleRect(x,y,r,rect.x,rect.y,rect.w,rect.h);x=res.x;y=res.y;}}
  for(const car of cars){if(circleVsRect(x,y,r,car.x,car.y,car.w,car.h)){const res=resolveCircleRect(x,y,r,car.x,car.y,car.w,car.h);x=res.x;y=res.y;}}
  return{x,y};
}
function nearestCopyCars(cars,cx,cy){
  return cars.map(c=>{
    const wx=c.x-Math.round((c.x+c.w/2-cx)/TOTAL_W)*TOTAL_W;
    const wy=c.y-Math.round((c.y+c.h/2-cy)/TOTAL_H)*TOTAL_H;
    return{x:wx,y:wy,w:c.w,h:c.h};
  });
}

// ── Ray-cast FOV ──────────────────────────────────────────────────────────────
function rayVsAABB(ox,oy,dx,dy,rx,ry,rw,rh){
  const iX=dx?1/dx:Infinity,iY=dy?1/dy:Infinity;
  const tx1=(rx-ox)*iX,tx2=(rx+rw-ox)*iX,ty1=(ry-oy)*iY,ty2=(ry+rh-oy)*iY;
  const tN=Math.max(Math.min(tx1,tx2),Math.min(ty1,ty2));
  const tF=Math.min(Math.max(tx1,tx2),Math.max(ty1,ty2));
  if(tF<0||tN>tF)return null;
  return tN<0?tF:tN;
}
function castRay(ox,oy,angle,maxD,rects,cars){
  const dx=Math.cos(angle),dy=Math.sin(angle);let t=maxD;
  for(const r of rects){const h=rayVsAABB(ox,oy,dx,dy,r.x,r.y,r.w,r.h);if(h!==null&&h<t)t=h;}
  for(const c of cars){const h=rayVsAABB(ox,oy,dx,dy,c.x,c.y,c.w,c.h);if(h!==null&&h<t)t=h;}
  return t;
}
function buildFovPoly(ox,oy,centerAngle,halfFov,maxD,rects,cars){
  const pts=[{x:ox,y:oy}];
  for(let i=0;i<=FOV_RAYS;i++){
    const a=centerAngle-halfFov+(i/FOV_RAYS)*halfFov*2;
    const d=castRay(ox,oy,a,maxD,rects,cars);
    pts.push({x:ox+Math.cos(a)*d,y:oy+Math.sin(a)*d});
  }
  return pts;
}
function pointInPoly(px,py,poly){
  let inside=false;
  for(let i=1,j=poly.length-1;i<poly.length;j=i++){
    const xi=poly[i].x,yi=poly[i].y,xj=poly[j].x,yj=poly[j].y;
    if(((yi>py)!==(yj>py))&&(px<(xj-xi)*(py-yi)/(yj-yi)+xi))inside=!inside;
  }
  return inside;
}

// ── FOV openness (sparse ray sample) ─────────────────────────────────────────
function estimateFovOpenness(ox,oy,angle,halfFov,maxDist,rects,cars){
  const N=7;let total=0;
  for(let i=0;i<N;i++){
    const a=angle-halfFov+(i/(N-1))*halfFov*2;
    total+=castRay(ox,oy,a,maxDist,rects,cars);
  }
  return total/N;
}
function pickOpenScanAngle(ox,oy,halfFov,maxDist,rects,cars){
  const N=16,results=[];
  for(let i=0;i<N;i++){
    const a=(i/N)*Math.PI*2;
    results.push({a,open:estimateFovOpenness(ox,oy,a,halfFov,maxDist,rects,cars)});
  }
  results.sort((a,b)=>b.open-a.open);
  const threshold=results[0].open*0.6;
  const good=results.filter(r=>r.open>=threshold);
  return good[Math.floor(Math.random()*good.length)].a;
}

// ── Rope path ─────────────────────────────────────────────────────────────────
function ptInRect(px,py,rx,ry,rw,rh){return px>rx&&px<rx+rw&&py>ry&&py<ry+rh;}
function segHitsRect(ax,ay,bx,by,rx,ry,rw,rh){
  if(Math.min(ax,bx)>rx+rw||Math.max(ax,bx)<rx)return false;
  if(Math.min(ay,by)>ry+rh||Math.max(ay,by)<ry)return false;
  if(ptInRect(ax,ay,rx,ry,rw,rh))return true;
  const dx=bx-ax,dy=by-ay;
  const edges=[[rx,ry,rw,0],[rx,ry+rh,rw,0],[rx,ry,0,rh],[rx+rw,ry,0,rh]];
  for(const[ex,ey,edx,edy]of edges){
    const denom=dx*edy-dy*edx;if(Math.abs(denom)<1e-10)continue;
    const t=((ex-ax)*edy-(ey-ay)*edx)/denom,u=((ex-ax)*dy-(ey-ay)*dx)/denom;
    if(t>1e-4&&t<1-1e-4&&u>=0&&u<=1)return true;
  }
  return false;
}
function ropeDist(ax,ay,bx,by){return Math.sqrt((bx-ax)**2+(by-ay)**2);}
function buildRopePath(ax,ay,bx,by,obstacles,maxBends=6){
  let path=[{x:ax,y:ay},{x:bx,y:by}];
  for(let bend=0;bend<maxBends;bend++){
    let inserted=false;
    for(let si=0;si<path.length-1&&!inserted;si++){
      const a=path[si],b=path[si+1];
      let hitObs=null,hitDist=Infinity;
      for(const o of obstacles){
        if(!segHitsRect(a.x,a.y,b.x,b.y,o.x,o.y,o.w,o.h))continue;
        const d=ropeDist(a.x,a.y,o.x+o.w/2,o.y+o.h/2);
        if(d<hitDist){hitDist=d;hitObs=o;}
      }
      if(!hitObs)continue;
      const P=1.5;
      const corners=[{x:hitObs.x-P,y:hitObs.y-P},{x:hitObs.x+hitObs.w+P,y:hitObs.y-P},{x:hitObs.x+hitObs.w+P,y:hitObs.y+hitObs.h+P},{x:hitObs.x-P,y:hitObs.y+hitObs.h+P}];
      let best=null,bestLen=Infinity;
      for(const c of corners){
        if(segHitsRect(a.x,a.y,c.x,c.y,hitObs.x,hitObs.y,hitObs.w,hitObs.h))continue;
        if(segHitsRect(c.x,c.y,b.x,b.y,hitObs.x,hitObs.y,hitObs.w,hitObs.h))continue;
        const len=ropeDist(a.x,a.y,c.x,c.y)+ropeDist(c.x,c.y,b.x,b.y);
        if(len<bestLen){bestLen=len;best=c;}
      }
      if(best){path=[...path.slice(0,si+1),best,...path.slice(si+1)];inserted=true;}
    }
    if(!inserted)break;
  }
  return path;
}
function ropeLength(path){
  let len=0;for(let i=0;i<path.length-1;i++)len+=ropeDist(path[i].x,path[i].y,path[i+1].x,path[i+1].y);
  return len;
}

// ── Neighbor helpers ──────────────────────────────────────────────────────────
function findNearestHouseDoor(dogX,dogY){
  const H1S=HOUSE1_START,H1E=HOUSE1_END,H2S=HOUSE2_START,H2E=HOUSE2_END,G=PLAYER_SIZE;
  const bx0=Math.floor(dogX/BLOCK)*BLOCK,by0=Math.floor(dogY/BLOCK)*BLOCK;
  let bestDist=Infinity,best=null;
  for(let bi=-1;bi<=1;bi++){
    for(let bj=-1;bj<=1;bj++){
      const ox=bx0+bi*BLOCK,oy=by0+bj*BLOCK;
      const m1x=ox+(H1S+H1E)/2,m2x=ox+(H2S+H2E)/2;
      const m1y=oy+(H1S+H1E)/2,m2y=oy+(H2S+H2E)/2;
      const doors=[
        {x:ox+H1S-G,y:m1y},{x:ox+H1S-G,y:m2y}, // left-col: left doors
        {x:ox+H2E+G,y:m1y},{x:ox+H2E+G,y:m2y}, // right-col: right doors
      ];
      for(const d of doors){
        const dist=Math.sqrt((d.x-dogX)**2+(d.y-dogY)**2);
        if(dist<bestDist){bestDist=dist;best=d;}
      }
    }
  }
  return best;
}

// A* pathfinder for neighbor navigation
// Grid cell = 20px; radius = 8px (fits through 40px back yard gap with 24px clearance)
const NB_GRID=20, NB_RADIUS=10;
function nbIsClear(px,py,houseRects,carRects){
  for(const r of houseRects)if(circleVsRect(px,py,NB_RADIUS,r.x,r.y,r.w,r.h))return false;
  for(const c of carRects)if(circleVsRect(px,py,NB_RADIUS,c.x,c.y,c.w,c.h))return false;
  return true;
}
function nbFindPath(sx,sy,tx,ty,houseRects,carRects){
  const G=NB_GRID;
  const gc=(x,y)=>({x:Math.round(x/G)*G, y:Math.round(y/G)*G});
  const start=gc(sx,sy), goal=gc(tx,ty);
  const key=({x,y})=>`${x},${y}`;
  const open=[{...start,g:0,h:0,f:0,parent:null}];
  const closed=new Set(), gMap=new Map();
  gMap.set(key(start),0);
  const dirs=[[G,0],[-G,0],[0,G],[0,-G],[G,G],[G,-G],[-G,G],[-G,-G]];
  let best=null, iters=0;
  while(open.length&&iters++<400){
    open.sort((a,b)=>a.f-b.f);
    const cur=open.shift();
    const ck=key(cur);
    if(closed.has(ck))continue;
    closed.add(ck);
    if(Math.abs(cur.x-goal.x)<=G&&Math.abs(cur.y-goal.y)<=G){best=cur;break;}
    for(const[dx,dy]of dirs){
      const nx=cur.x+dx,ny=cur.y+dy,nk=`${nx},${ny}`;
      if(closed.has(nk))continue;
      if(!nbIsClear(nx,ny,houseRects,carRects))continue;
      const ng=cur.g+Math.sqrt(dx*dx+dy*dy);
      if(gMap.has(nk)&&gMap.get(nk)<=ng)continue;
      gMap.set(nk,ng);
      const h=Math.sqrt((nx-goal.x)**2+(ny-goal.y)**2);
      open.push({x:nx,y:ny,g:ng,h,f:ng+h,parent:cur});
    }
  }
  if(!best)return null;
  const path=[];
  let n=best;
  while(n){path.unshift({x:n.x,y:n.y});n=n.parent;}
  return path;
}

function steerToward(nx,ny,targetX,targetY,speed,dt2,houseRects,carRects,radius=PLAYER_SIZE){
  // Simple steering for non-neighbor use (player/dog leash etc)
  const dx=targetX-nx,dy=targetY-ny,d=Math.sqrt(dx*dx+dy*dy);
  if(d<1)return{x:nx,y:ny};
  const step=speed*dt2,ux=dx/d,uy=dy/d,r=radius;
  function isClear(px,py){
    for(const rect of houseRects)if(circleVsRect(px,py,r,rect.x,rect.y,rect.w,rect.h))return false;
    for(const car of carRects)if(circleVsRect(px,py,r,car.x,car.y,car.w,car.h))return false;
    return true;
  }
  for(const deg of[0,30,-30,60,-60,90,-90,120,-120,150,-150,180]){
    const rad=deg*Math.PI/180;
    const cx=ux*Math.cos(rad)-uy*Math.sin(rad),cy=ux*Math.sin(rad)+uy*Math.cos(rad);
    if(isClear(nx+cx*step,ny+cy*step))return{x:nx+cx*step,y:ny+cy*step};
  }
  return{x:nx,y:ny};
}



// Build a simple perimeter path from (sx,sy) to door (doorX,doorY).
// Uses the 4 outer corners of the nearest house as waypoints.
function nbPerimeterPath(sx, sy, doorX, doorY, blockX, blockY){
  const G = PLAYER_SIZE + 4; // gap outside house walls
  const H1S=HOUSE1_START, H1E=HOUSE1_END, H2S=HOUSE2_START, H2E=HOUSE2_END;
  // Determine which house quadrant the door belongs to
  // Door is on left face (x = ox+H1S-PLAYER_SIZE) or right face (x = ox+H2E+PLAYER_SIZE)
  // Generate 4 perimeter corners for the relevant house
  const isLeft = doorX < blockX + (H1S+H2E)/2;
  const isTop  = doorY < blockY + (H1S+H2E)/2;
  const hx = isLeft ? H1S : H2S;
  const hy = isTop  ? H1S : H2S;
  const hw = H1E - H1S; // 140
  // 4 corners of this house with gap
  const corners = [
    {x: blockX+hx-G,    y: blockY+hy-G   },
    {x: blockX+hx+hw+G, y: blockY+hy-G   },
    {x: blockX+hx+hw+G, y: blockY+hy+hw+G},
    {x: blockX+hx-G,    y: blockY+hy+hw+G},
  ];
  // Find nearest corner to start, and which corner the door is nearest to
  let startCornerIdx = 0, minStartD = Infinity;
  let doorCornerIdx  = 0, minDoorD  = Infinity;
  for(let i=0;i<4;i++){
    const ds = (corners[i].x-sx)**2    + (corners[i].y-sy)**2;
    const dd = (corners[i].x-doorX)**2 + (corners[i].y-doorY)**2;
    if(ds<minStartD){minStartD=ds;startCornerIdx=i;}
    if(dd<minDoorD) {minDoorD=dd;doorCornerIdx=i;}
  }
  // Walk corners from startCornerIdx to doorCornerIdx (try both directions, pick shorter)
  const pathCW=[], pathCCW=[];
  let i=startCornerIdx;
  while(i!==doorCornerIdx){pathCW.push(corners[i]);i=(i+1)%4;}
  pathCW.push(corners[doorCornerIdx]);
  i=startCornerIdx;
  while(i!==doorCornerIdx){pathCCW.push(corners[i]);i=(i+3)%4;}
  pathCCW.push(corners[doorCornerIdx]);
  const chosen = pathCW.length <= pathCCW.length ? pathCW : pathCCW;
  return [{x:sx,y:sy}, ...chosen, {x:doorX,y:doorY}];
}


// ── Dog grass-target picker ───────────────────────────────────────────────────
// Samples tile centers in a grid around (cx,cy) and picks a random grass tile.
function pickGrassTarget(cx, cy, radius){
  const TILE_STEP = 40; // check every 40px (one grid cell)
  const c0 = Math.floor((cx - radius) / TILE_STEP) * TILE_STEP;
  const c1 = Math.ceil ((cx + radius) / TILE_STEP) * TILE_STEP;
  const r0 = Math.floor((cy - radius) / TILE_STEP) * TILE_STEP;
  const r1 = Math.ceil ((cy + radius) / TILE_STEP) * TILE_STEP;
  const lawnCandidates = [], greenCandidates = [];
  for(let tx = c0; tx <= c1; tx += TILE_STEP){
    for(let ty = r0; ty <= r1; ty += TILE_STEP){
      const dx = tx - cx, dy = ty - cy;
      if(dx*dx + dy*dy > radius*radius) continue;
      if(isLawnSafe(tx, ty)) lawnCandidates.push({x: tx, y: ty});
      else if(isGreenSafe(tx, ty)) greenCandidates.push({x: tx, y: ty});
    }
  }
  // Prefer lawn tiles; fall back to any green
  const candidates = lawnCandidates.length > 0 ? lawnCandidates : greenCandidates;
  if(candidates.length > 0)
    return candidates[Math.floor(Math.random() * candidates.length)];
  // Fallback: expand search
  for(let d = TILE_STEP; d <= radius * 2; d += TILE_STEP){
    for(let a = 0; a < Math.PI * 2; a += Math.PI / 8){
      const tx = cx + Math.cos(a) * d, ty = cy + Math.sin(a) * d;
      if(isGreenSafe(tx, ty)) return {x: tx, y: ty};
    }
  }
  return null;
}


// ── Circle-circle separation ──────────────────────────────────────────────────
function separateCircles(ax, ay, ar, bx, by, br){
  const dx=ax-bx, dy=ay-by;
  const dist=Math.sqrt(dx*dx+dy*dy)||0.001;
  const overlap=ar+br-dist;
  if(overlap<=0) return {ax,ay,bx,by};
  const nx=dx/dist, ny=dy/dist;
  // Push apart equally
  return {
    ax: ax+nx*overlap*0.5, ay: ay+ny*overlap*0.5,
    bx: bx-nx*overlap*0.5, by: by-ny*overlap*0.5,
  };
}

// ── Main component ────────────────────────────────────────────────────────────
const TILESET_B64 = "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JrAAAAITWAAAgQksAIDABBYAQGACCwAgMIEFABCYwAIACExgAQAEJrAAAAITWAAAgQksAIDABBYAQGACCwAgMIEFABCYwAIACExgAQAElr98+XLsGQAAuoorWAAAgQksAIDABBYAQGACCwAgMIEFABBYFnsA4iuXalOTy6PljVwut1IdqiyMVdeK1lprrbXWRl9L5/KYhl5XLtVmpxcLWfPHX6k30pn5iQ/z37+11lprrbWHt5aO5hZhr5uaXN7/X34ulytkzanJZWuttdZaa+OupaMJrJ6Wz+V2rlq/y3t+sQvWvt8fGy1v5K211lprH7C1dDSBBQAQmMDqae1cbqU69Pe//p5f7IK17/fHVqpDbWuttdbaB2wtHU1g9brKwli9ke7/Sr2RVhbGrLXWWmutjbuWjpY++eSTsWcgptqt/m89//D5M5tDp++02/nvvHD+X/3hFz7k21ustdZaa609vLV0NI9pYFc+lzvwJetOXBvx1NZaa621dD23CNl1P//Zd+LaiKe21lprraXrCSwAgMAEFgBAYAILACAwH/Z8RAYHB3O53NbWVqPRiD0LAPF5XehuAuuIzM/PRznvlStXopwXgHvzutDd3CIEAAhMYAEABCawAAACE1gAAIEJLACAwAQWAEBgAgsAIDCBBQAQmMACAAhMYAEABCawAAACE1gAAIEJLACAwAQWAEBgAgsAIDCBBQAQmMACAAhMYAEABCawAAACy1++fDn2DAAAXcUVLACAwAQWAEBgAgsAIDCBBQAQmMACAAhMYAEABCawAAACE1gAAIEJLACAwAQWAEBgAgsAIDCBBQAQmMACAAhMYAEABCawAAACE1gAAIEJLACAwAQWAEBgWewBesXg4GCU825ubkY5LwD35nWhuwmsIzI/Px/lvFeuXIlyXgDuzetCd3OLEAAgMIEFABCYwAIACExgAQAEJrAAAAITWAAAgQksAIDABBYAQGACCwAgMIEFABCYwAIACExgAQAEJrAAAAITWAAAgQksAIDABBYAQGACCwAgMIEFABCYwAIACCx/+fLl2DMAAHQVV7AAAAITWAAAgQksAIDABBYAQGACCwAgMIEFABCYwAIACExgAQAElsUeAAB6UZqmUc7bbDajnLfXCKzwtvrrb52r3Tzzzq2Tt+8O3q33b59snxx/59NHP8k72ebXz33r6M+by+Wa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AACBCSwAgMAEFgBAYAILACAwgQUAEJjAAgAITGABAAQmsAAAAkuvXL661Zyt1cve7BkA4EGUiq1qpbFQ2ouTuLs4v7u6vFEqtrKeCgBgUJWKrdXljcX53STuHt4izKedaqWR7VgAAIOrWmnk087B8dEerIXSXkbzAAAMvN6UsskdACCwo8Daas5mOAcAwEDrTanDwGrvJ7V6OaN5AAAGXq1ebu8nB8dxpxtvbs+trC95TAMAwLE1dwor60ub23OdbpxeWruY9TwAACdBc6ewVrsQ2eQOABCcwAIACExgAQAEJrAAAAITWAAAgQksAIDABBYAQGACCwAgMIEFABDY0AVW3MllPQIAcMINX2D9+bswAgA8JOmVy1e3mrO1etmbPQMAPIhSsVWtNBZKe3ESdxfnd1eXN0rFVtZTAQAMqlKxtbq8sTi/m8Tdw1uE+bRTrTSyHQsAYHBVK4182jk4PtqDtVDay2geAICB15tSQ7fJHQDgYTsKrK3mbIZzAAAMtN6UOgys9n5Sq5czmgcAYODV6uX2nz8NKu50483tuZX1JY9pAAA4tuZOYWV9aXN7rtON00trF/9zH5fL5SYmJo59mevXrx977eTkZCbXBQAevQf5vX/jxo07d+58RK7b3Cms1S5EUZR78cUXP+Cq6+vrx77wSy+9dOy1L7/88sO4bpIkzz377LH/zQDA8fzTl19+/PHHC4X73y57kN/7y8vLx35t5eFd118RAgAEJrAAAAITWAAAgQksAIDABBYAQGACCwAgMIEFABCYwAIACExgAQAEJrAAAAITWAAAgQksAIDABBYAQGACCwAgMIEFABCYwAIACExgAQAEJrAAAAITWAAAgQksAIDABBYAQGACCwAgMIEFABCYwAIACExgAQAEJrAAAAITWAAAgQksAIDABBYAQGACCwAgMIEFABCYwAIACExgAQAEJrAAAAITWAAAgQksAIDABBYAQGAfxcBKkiTrEQAAju+jGFhjY2NZjwAAcHy5F1988QP+8fj4eBwfM8KuX79+vIUP9bq/9oXfuDlz63j/5mN7qvWJL29eesQXjaJoZ+raP/rx9Ud/XQA+1Fdf+dlMrvuV57+WyXWf/u+eKJVKhULhvv/0QX7v37hx486dO8db+/Cum37w4ps3bx7vqg/o4V037nwUX7QDgBMsdzOXy+U+4ANOYG88pH/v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AgsAILDciy++mPUMAAAnilewAAACE1gAAIEJLACAwAQWAEBgAgsAIDCBBQAQmMACAAhMYAEABCawAAACE1gAAIEJLACAwAQWAEBgAgsAIDCBBQAQmMACAAhMYAEABCawAAACE1gAAIGlWQ8wLCYnJzO57vXr1zO5LgAfzO+Fk01gPSLr6+uZXPell17K5LoAfDC/F042twgBAAITWAAAgQksAIDABBYAQGACCwAgMIEFABCYwAIACExgAQAEJrAAAAITWAAAgQksAIDABBYAQGACCwAgMIEFABCYwAIACExgAQAEJrAAAAITWAAAgQksAIDAci+++GLWMwAAnChewQIACExgAQAEJrAAAAITWAAAgQksAIDA0qwHIHufOP/WF19ofKZ0LYqibzbP/9JvlL99babPtR8//9bnl15dKO1FUbTVnP3ljc9+p++1T5x75/NLjYWnrkVRtPXa+V/eKL/xZ6f6XPv42Xf+3ue2PvvUtSiKXn3t/D/9xsJ3v9/v2uKZdy99buszT16Louibr5+/8o2FnR9M9bl27vT1l57fujvzy68s7L452efa2cL1l57/w4XStSiKtprnX37lub1Wv2vPzdx48cI3F57aPbju//Fvn/uztyb6XHt2+sbFv/FHd79WV3/r2e+/3e/a06du/t2/8Ud3v1b/7LeeffOd8T7XFqbe+2/++h/d/Xx/5befbb071ufamclb71v71vXR/tf+nZ/6488+tRtF0auvzf2L3/l0/2tPjbf/67/6Hz/z5F4URd98ffZX/90z79zM97l2cqz9d37qT+7O/C9+51PX3+t/7e2//Vf+5O731a//+09df2+kz7UTo7f/q5/4T3f/+/6r//D0jVv9rh0fvf23/tK3nitdi6LoD5vn//Xv/sjNvteOjuz/rb/cs/b/+ZFbt/v9hTI6sv/TP75992v1f//efP9r82nnhR/bvvu1+o3/d769n/S5diTtfG6xefC12mqe3/iD0u2+16ZJ93M/+tpzT+5FUfSHr89+4w+e2u/0+wpFmnSfL7/+XOlaLoq2mudfaTzZ/1oGl8c0DLsn595aXd4YHdm/e+bW7XRlfen13Q/vpI+ff2t1eWM8f7T2ZjtdWV/qp7E+Pvv26vLG+Ojto7W3RlbWl76zN/2haz82+/baPWsvry/9aR9rnzj3ztqX6xM9a2/cGvnvf6HyvT767LEz7659uT413r575t2b+ctfr3yvjz4rnnl3bXnj1MStu2feuTF6eX2pn7abO/3u//Tl96/9H76+tPvmh689X7i+9uX6zOTR2reuj17+euVaH203O3Nj7cv1wtR7d8+03h27/PXKXh9td27mxtryxulTN++eefOd8cvrS/104dnpG6vLG2enj9Z+/+3xlfWlfrrwzKmba1/eODt9o2ftxOWvL/2gjy48PfXe2pfr52aO1v7ZWxOXv155s48uLEy9t7q8cb5w/e6Za63JlfWlfppyZvK9r/7MN4pn3r17ZucHU1/5xc+9db2ftbd+/r/9xmNn37l75nvfP/X3/7fP9dOUpyZuffVnvvF4z9rvfv/UV37xc+/c6GPtePvnf+YbT5x7++6ZN/5s+u//4uf66dGp8fbPfek3P3H+rbtnvn1t5uf+yd98t4+1k2Ptn/vSK0/Ote6eeX238HP/5Pl+WnZy7PY/+OJvlopHa5s7hf/xl/5mPy07Pnr7H3zxlfnH3rx75lvfO/3zv/R8Pz06nt9f+cIrTz/xg7tn/tMbZ1b/9+dvtr3AccKJ6GH3hRc2e+sqiqLRkf0vvLDZz9ovvtDorasoisbz+198odHfdRu9hRRF0fjo7S/0t7Zauc/aaqXP625O/PDaidHbX/rpvj7fL/30Zm9dRVE0Nd7uc+0XX9jsLaQoik5N3Ppif1/nL7zQuHdtn1+rL77Q6K2rKIpmJm/1+d/oSz+92VtXURQVpt7r+/Nt9NZVFEWnT93s/3ujt66iKDo7fbPPz/cLLzR66yqKorPTN/peu9lbV1EUnZu50f/PQm9dRVF0vnC9/8+3t66iKCqeebf/n4Xeuoqi6LGz7/T7s1BpPP7Dax8/+84X+v05avTWVRRFT5x7u8/rViuN3rqKougT59/qe+2rvXUVRdGTc61q5dV+1l5aerW3rqIoKhVbl5b6Wvv5pVd76yqKoh957M3P97m28mpvXUVR9PQTP/h8fzMz0ATWsDu4u/c+By+D97H2Wp8n73VwB6efk/danL/Ph9335L3K9/uw+54Mu/ZHf+Q+H3bfk/f6sU/u9HnyXv/F09/r8+S9fvST9/mw+5681489/d0+T97rL33qPh9235P3+suffqPPk/f6iWfuc4n7ngx93ft82H1P3uuvPPunfZ68108+e59L3Pdkn5f4yc/0ed37re1v5p/6zHf6PHmvv/bcfT7srz337X7W/vWF+6y978k+L9HndRlo/z+/AT/QmXyMFgAAAABJRU5ErkJggg==";

export default function PoopAlready(){
  const canvasRef=useRef(null),stateRef=useRef(null),keysRef=useRef({});
  const animRef=useRef(null),tileImgRef=useRef(null);
  const[message,setMessage]=useState(null);
  const[ready,setReady]=useState(false);

  function initState(score){
    const count=Math.max(8,8+score*4);
    const cars=generateCars(),enemies=generateEnemies(count);
    const sx=BLOCK*1+200,sy=BLOCK*1+200; // start on lawn margin (left of top-left house)
    return{
      cars,enemies,
      player:{x:sx,y:sy,lastDirX:0,lastDirY:0},
      dog:{
        x:sx+16,y:sy,vx:0,vy:0,
        headAngle:0,scanAngle:0,scanTimer:2.0,
        lockedOn:false,lockedEnemyIdx:-1,
        travelAngle:Math.PI/2,steadyTimer:0,
        stopped:false, jumpV:0, jumpY:0, treatTimer:0, treatPhase:'',
        grassTarget:null, grassLookTimer:0, grassPhase:'look', // look then walk
        lastScaredAngle:0,scaredTrackTimer:0,
      },
      camera:{x:sx-360,y:sy-270},
      bh:0,scared:false,treats:10,
      wasStoppedLastFrame:false, wasScaredLastFrame:false,
      nbArmed:false, poopCount:0,
      timeLeft:5*60,
      neighbor:{state:'hidden',x:0,y:0,doorX:0,doorY:0,bounceT:0,chaseTimer:0,scaredTimer:0,doorPauseTimer:0,path:null,pathTimer:0,chasePath:null},
    };
  }

  useEffect(()=>{
    const img=new Image();
    img.onload=()=>{tileImgRef.current=img;stateRef.current=initState(0);setReady(true);};
    img.src=`data:image/png;base64,${TILESET_B64}`;
  },[]);

  useEffect(()=>{
    if(!ready)return;
    const canvas=canvasRef.current,ctx=canvas.getContext('2d');
    ctx.imageSmoothingEnabled=false;
    const onKeyDown=e=>{
      keysRef.current[e.key]=true;
      if(e.key===' '){
        const st=stateRef.current;
        if(st&&st.treats>0&&!st.dog.treatTimer){
          st.treats--;
          st.dog.treatPhase='approaching';
          st.dog.treatTimer=0;
          st.dog.grassTarget=null;
          st.dog.grassLookTimer=0;
        }
      }
    };
    const onKeyUp=e=>{keysRef.current[e.key]=false;};
    window.addEventListener('keydown',onKeyDown);
    window.addEventListener('keyup',onKeyUp);
    let lastT=null,scoreAccum=0,gameOver=false;

    function loop(ts){
      const dt=lastT?Math.min((ts-lastT)/1000,0.05):0.016;
      lastT=ts;
      const state=stateRef.current;
      const{player,dog,camera,cars,enemies}=state;
      const SPEED=150;

      // ── Player ──────────────────────────────────────────────────────────────
      const keys=keysRef.current;
      let dx=0,dy=0;
      if(keys['ArrowLeft']||keys['a']||keys['A'])dx-=1;
      if(keys['ArrowRight']||keys['d']||keys['D'])dx+=1;
      if(keys['ArrowUp']||keys['w']||keys['W'])dy-=1;
      if(keys['ArrowDown']||keys['s']||keys['S'])dy+=1;
      if(dx&&dy){dx*=0.707;dy*=0.707;}
      if(dx||dy){const dm=Math.sqrt(dx*dx+dy*dy);player.lastDirX=dx/dm;player.lastDirY=dy/dm;}
      const pnx=player.x+dx*SPEED*dt,pny=player.y+dy*SPEED*dt;
      const pHR=nearbyHouseRects(pnx,pny,BLOCK);
      const pCars=nearestCopyCars(cars,pnx,pny);
      let pr=resolveEntity(pnx,pny,PLAYER_SIZE/2,pHR,pCars);
      pr=resolveEntity(pr.x,pr.y,PLAYER_SIZE/2,pHR,pCars);
      player.x=pr.x;player.y=pr.y;
      if(dog.stopped||(dog.treatPhase==='eating'&&dog.treatTimer>0)){
        const lpx=player.x-dog.x,lpy=player.y-dog.y,ld=Math.sqrt(lpx*lpx+lpy*lpy);
        if(ld>LEASH_MAX){player.x=dog.x+(lpx/ld)*LEASH_MAX;player.y=dog.y+(lpy/ld)*LEASH_MAX;}
      }

      // ── Dog ─────────────────────────────────────────────────────────────────
      const playerMoving=(dx!==0||dy!==0);
      const newTravelAngle=playerMoving?Math.atan2(player.lastDirY,player.lastDirX):dog.travelAngle;

      if(!dog.stopped){
        const dHR   = nearbyHouseRects(dog.x, dog.y, BLOCK*1.5);
        const dCars = nearestCopyCars(cars, dog.x, dog.y);
        const DOG_SPEED = 110;

        // ── Pick grass target ───────────────────────────────────────────────
        // Abandon target if it's now outside leash range from player
        if(dog.grassTarget){
          const gtToPlayerDx = dog.grassTarget.x - player.x;
          const gtToPlayerDy = dog.grassTarget.y - player.y;
          if(gtToPlayerDx*gtToPlayerDx + gtToPlayerDy*gtToPlayerDy > LEASH_MAX*LEASH_MAX){
            dog.grassTarget = null;
            dog.grassLookTimer = 0;
          }
        }
        // Pick new target if none, timer expired, or just abandoned
        if(!state.scared && (!dog.grassTarget || dog.grassLookTimer <= 0)){
          // Anticipate player position: 1.5s ahead if moving, current if stationary
          const anticipateSecs = playerMoving ? 1.5 : 0;
          const anchorX = player.x + player.lastDirX * SPEED * anticipateSecs;
          const anchorY = player.y + player.lastDirY * SPEED * anticipateSecs;
          dog.grassTarget = pickGrassTarget(anchorX, anchorY, LEASH_MAX)
                          || pickGrassTarget(player.x, player.y, LEASH_MAX)
                          || pickGrassTarget(player.x, player.y, LEASH_MAX*3)
                          || null;
          dog.grassLookTimer = 0.9 + Math.random() * 0.2;
          dog.grassPhase = 'look';
          if(dog.grassTarget && !dog.lockedOn){
            dog.scanAngle = Math.atan2(dog.grassTarget.y - dog.y, dog.grassTarget.x - dog.x);
          }
        }
        dog.grassLookTimer -= dt;

        // ── Treat mechanic ─────────────────────────────────────────────────
        if(dog.treatPhase==='approaching'){
          // Run toward player until close enough
          const tpDx=player.x-dog.x,tpDy=player.y-dog.y;
          const tpDist=Math.sqrt(tpDx*tpDx+tpDy*tpDy);
          if(tpDist>PLAYER_SIZE*2){
            const step=DOG_SPEED*2*dt;
            const nx=dog.x+(tpDx/tpDist)*step,ny=dog.y+(tpDy/tpDist)*step;
            const res=resolveEntity(nx,ny,DOG_SIZE/2,dHR,dCars);
            dog.x=res.x;dog.y=res.y;
          } else {
            // Close enough — enter eating phase, freeze dog
            dog.vx=0;dog.vy=0;
            dog.treatPhase='eating';
            dog.treatTimer=4.0;
          }
        } else if(dog.treatPhase==='eating'){
          // Dog is frozen while eating
          dog.vx=0;dog.vy=0;
          dog.treatTimer-=dt;
          if(dog.treatTimer<=0){
            dog.treatTimer=0;
            dog.treatPhase='';
            dog.grassTarget=null;
            dog.grassLookTimer=0;
          }
        } else {

        // ── Move toward target ──────────────────────────────────────────────
        let tvx = 0, tvy = 0;
        const gt = dog.grassTarget || {x: dog.x, y: dog.y}; // null-safe
        const gtDx = gt.x - dog.x, gtDy = gt.y - dog.y;
        const gtDist = Math.sqrt(gtDx*gtDx + gtDy*gtDy);

        if(playerMoving){
          // Target: position to the right of player (90° clockwise from travel)
          // right vector = (lastDirY, -lastDirX)
          const pdx = player.lastDirX, pdy = player.lastDirY;
          const rightX = pdy, rightY = -pdx; // 90° clockwise
          const walkTargetX = player.x + rightX * 28 + pdx * 10;
          const walkTargetY = player.y + rightY * 28 + pdy * 10;
          const wtDx = walkTargetX - dog.x, wtDy = walkTargetY - dog.y;
          const wtDist = Math.sqrt(wtDx*wtDx + wtDy*wtDy) || 1;
          // Also blend in grass target direction slightly
          const grassDirX = gtDist > 1 ? gtDx/gtDist : 0;
          const grassDirY = gtDist > 1 ? gtDy/gtDist : 0;
          const walkDirX = wtDx/wtDist, walkDirY = wtDy/wtDist;
          const blendX = walkDirX * 0.75 + grassDirX * 0.25;
          const blendY = walkDirY * 0.75 + grassDirY * 0.25;
          const blendD = Math.sqrt(blendX*blendX + blendY*blendY) || 1;
          tvx = (blendX/blendD) * DOG_SPEED * 1.4;
          tvy = (blendY/blendD) * DOG_SPEED * 1.4;
        } else {
          // Stationary player: look phase (1s), then walk phase
          if((dog.grassPhase === 'look' && !dog.lockedOn) || (dog.lockedOn && !playerMoving)){
            if(dog.grassPhase === 'look' && !dog.lockedOn && dog.grassLookTimer <= 0.45){
              dog.grassPhase = 'walk';
            }
            tvx = 0; tvy = 0; // stand still
          } else {
            // Walk toward grass target
            const step = DOG_SPEED * dt;
            if(gtDist > step){
              tvx = (gtDx/gtDist) * DOG_SPEED;
              tvy = (gtDy/gtDist) * DOG_SPEED;
            } else {
              // Snap exactly to target, zero velocity
              dog.x = gt.x; dog.y = gt.y;
              dog.vx = 0; dog.vy = 0;
              tvx = 0; tvy = 0;
              if(dog.grassPhase !== 'rest'){
                dog.grassPhase = 'rest';
                dog.grassLookTimer = 2.0 + Math.random() * 1.5;
              } else if(dog.grassLookTimer <= 0){
                dog.grassTarget = null;
              }
            }
          }
        }

        // Leash pull — only activate near max length
        const stX = player.x - dog.x, stY = player.y - dog.y;
        const stD = Math.sqrt(stX*stX + stY*stY);
        if(stD > LEASH_MAX * 0.85){
          const pull = Math.min(1,(stD - LEASH_MAX * 0.85) / (LEASH_MAX * 0.15));
          tvx = tvx * (1-pull) + (stX/stD) * DOG_SPEED * pull;
          tvy = tvy * (1-pull) + (stY/stD) * DOG_SPEED * pull;
        }

        dog.vx += (tvx - dog.vx) * dt * (playerMoving ? 10 : 6);
        dog.vy += (tvy - dog.vy) * dt * (playerMoving ? 10 : 6);
        let nx = dog.x + dog.vx*dt, ny = dog.y + dog.vy*dt;
        for(let p = 0; p < 3; p++){
          const res = resolveEntity(nx, ny, DOG_SIZE/2, dHR, dCars);
          nx = res.x; ny = res.y;
        }
        dog.x = nx; dog.y = ny;

        // Hard leash cap
        const capX = dog.x-player.x, capY = dog.y-player.y;
        const capD = Math.sqrt(capX*capX + capY*capY);
        if(capD > LEASH_MAX){
          let tx=dog.x, ty=dog.y;
          const pullX=(capX/capD)*(capD-LEASH_MAX)/8, pullY=(capY/capD)*(capD-LEASH_MAX)/8;
          for(let s=0;s<8;s++){
            const res=resolveEntity(tx-pullX, ty-pullY, DOG_SIZE/2, dHR, dCars);
            tx=res.x; ty=res.y;
          }
          dog.x=tx; dog.y=ty;
        }
        } // end treat else
      }else{dog.vx=0;dog.vy=0;}
      // Jump physics
      if(dog.jumpV>0||dog.jumpY>0){
        dog.jumpV-=DOG_SIZE*20*dt; // gravity
        dog.jumpY=Math.max(0,dog.jumpY+dog.jumpV*dt);
        if(dog.jumpY<=0){dog.jumpY=0;dog.jumpV=0;}
      }

      // ── Enemies ──────────────────────────────────────────────────────────────
      for(const e of enemies){
        const tdx=e.tx-e.x,tdy=e.ty-e.y,dist=Math.sqrt(tdx*tdx+tdy*tdy),step=ENEMY_SPEED*dt;
        if(dist>step){e.x+=tdx/dist*step;e.y+=tdy/dist*step;}
        else{
          e.x=e.tx;e.y=e.ty;
          const fwdIdx=e.dirIdx,leftIdx=(e.dirIdx+3)%4,rightIdx=(e.dirIdx+1)%4;
          const options=[fwdIdx,leftIdx,rightIdx];
          e.dirIdx=options[Math.floor(Math.random()*options.length)];
          const next=nextIntersection(e.x,e.y,e.dirIdx);e.tx=next.x;e.ty=next.y;
        }
      }

      // ── Camera ───────────────────────────────────────────────────────────────
      camera.x+=(player.x-canvas.width/2-camera.x)*dt*10;
      camera.y+=(player.y-canvas.height/2-camera.y)*dt*10;

      // ── Timer ────────────────────────────────────────────────────────────────
      state.timeLeft=Math.max(0,state.timeLeft-dt);
      if(state.timeLeft<=0&&!gameOver){
        gameOver=true;
        setMessage("💀 You have starved to death! Starting over...");
        setTimeout(()=>{scoreAccum=0;gameOver=false;setMessage(null);stateRef.current=initState(0);},3000);
      }

      // ── Entity-entity collision separation ────────────────────────────────────
      // Player vs dog
      {
        const r=PLAYER_SIZE/2+DOG_SIZE/2;
        const dx=dog.x-player.x, dy=dog.y-player.y;
        if(dx*dx+dy*dy < r*r){
          const s=separateCircles(dog.x,dog.y,DOG_SIZE/2,player.x,player.y,PLAYER_SIZE/2);
          dog.x=s.ax;dog.y=s.ay;player.x=s.bx;player.y=s.by;
        }
      }
      // Enemies vs player and dog
      for(const e of enemies){
        const ex=e.x-Math.round((e.x-player.x)/TOTAL_W)*TOTAL_W;
        const ey=e.y-Math.round((e.y-player.y)/TOTAL_H)*TOTAL_H;
        // vs player
        {
          const r=ENEMY_SIZE/2+PLAYER_SIZE/2;
          const dx=ex-player.x, dy=ey-player.y;
          if(dx*dx+dy*dy < r*r){
            const s=separateCircles(ex,ey,ENEMY_SIZE/2,player.x,player.y,PLAYER_SIZE/2);
            e.x+=(s.ax-ex);e.y+=(s.ay-ey);
            player.x=s.bx;player.y=s.by;
          }
        }
        // vs dog
        {
          const edx=e.x-Math.round((e.x-dog.x)/TOTAL_W)*TOTAL_W;
          const edy=e.y-Math.round((e.y-dog.y)/TOTAL_H)*TOTAL_H;
          const r=ENEMY_SIZE/2+DOG_SIZE/2;
          const dx=edx-dog.x, dy=edy-dog.y;
          if(dx*dx+dy*dy < r*r){
            const s=separateCircles(edx,edy,ENEMY_SIZE/2,dog.x,dog.y,DOG_SIZE/2);
            e.x+=(s.ax-edx);e.y+=(s.ay-edy);
            dog.x=s.bx;dog.y=s.by;
          }
        }
      }

      // ── FOV obstacles ────────────────────────────────────────────────────────
      const halfFov=FOV_ANGLE/2;
      const fovHR=nearbyHouseRects(dog.x,dog.y,FOV_DIST+200);
      const nearCars=nearestCopyCars(cars,dog.x,dog.y).filter(c=>{
        const ex=c.x+c.w/2-dog.x,ey=c.y+c.h/2-dog.y;
        return ex*ex+ey*ey<(FOV_DIST+200)**2;
      });

      // ── Dog FOV scanning ─────────────────────────────────────────────────────

      if((dog.treatPhase==='approaching'||dog.treatPhase==='eating')&&!dog.lockedOn){
        // Treat mode overrides scanning — always look at player
        const tpA=Math.atan2(player.y-dog.y,player.x-dog.x);
        dog.scanAngle=tpA;
        let daT=dog.scanAngle-dog.headAngle;
        while(daT>Math.PI)daT-=Math.PI*2;while(daT<-Math.PI)daT+=Math.PI*2;
        dog.headAngle+=daT*Math.min(dt*10,1);
      }else if(dog.stopped){
        // Squatting: random scan every ~1s
        dog.scanTimer-=dt;
        if(!state.wasStoppedLastFrame||dog.scanTimer<=0){
          dog.scanTimer=0.8+Math.random()*0.4;
          if(dog.lockedEnemyIdx<0&&dog.grassTarget){
            // Look toward grass target with slight random spread
            const gtA=Math.atan2(dog.grassTarget.y-dog.y,dog.grassTarget.x-dog.x);
            dog.scanAngle=gtA+(Math.random()-0.5)*0.6;
          }
        }
        let daSq=dog.scanAngle-dog.headAngle;
        while(daSq>Math.PI)daSq-=Math.PI*2;while(daSq<-Math.PI)daSq+=Math.PI*2;
        dog.headAngle+=daSq*Math.min(dt*5,1);
      }else if(dog.lockedOn){
        // Tracking enemy — works whether moving or stationary
        // scanAngle is set by lock-on block below; just rotate headAngle toward it
        let daL=dog.scanAngle-dog.headAngle;
        while(daL>Math.PI)daL-=Math.PI*2;while(daL<-Math.PI)daL+=Math.PI*2;
        dog.headAngle+=daL*Math.min(dt*8,1);
      }else{
        // Normal walking/standing scan
        if(playerMoving){
          // Update travel direction
          const dirChanged=Math.abs(newTravelAngle-dog.travelAngle)>0.1;
          if(dirChanged){
            dog.travelAngle=newTravelAngle;dog.steadyTimer=0;
            dog.scanAngle=newTravelAngle;dog.scanTimer=2.0;
          }else{
            dog.steadyTimer+=dt;
            dog.scanTimer-=dt;
            if(dog.scanTimer<=0){
              // Scan within ±25° of travel direction
              dog.scanTimer=1.8+Math.random()*0.4;
              const spread=Math.PI/7.2;
              dog.scanAngle=dog.travelAngle+(Math.random()*2-1)*spread;
            }
          }
        }else{
          // Standing still
          dog.travelAngle=newTravelAngle;dog.steadyTimer=0;
          if((dog.grassPhase==='look'||dog.grassPhase==='walk')&&dog.grassTarget&&!dog.lockedOn){
            dog.scanAngle=Math.atan2(dog.grassTarget.y-dog.y,dog.grassTarget.x-dog.x);
          } else {
            // Rest phase: free random scan
            dog.scanTimer-=dt;
            if(dog.scanTimer<=0){
              dog.scanTimer=1.0+Math.random()*0.5;
              dog.scanAngle=pickOpenScanAngle(dog.x,dog.y,halfFov,FOV_DIST,fovHR,nearCars);
            }
          }
        }
        let da=dog.scanAngle-dog.headAngle;
        while(da>Math.PI)da-=Math.PI*2;while(da<-Math.PI)da+=Math.PI*2;
        dog.headAngle+=da*Math.min(dt*5,1);
      }
      state.wasStoppedLastFrame=dog.stopped;

      // ── Wall avoidance on headAngle ──────────────────────────────────────────
      // Find the most open direction near headAngle (within ±90°).
      // Smoothly steer headAngle toward it at a fixed angular speed.
      // This is instantaneous in its decision but smooth in its motion.
      if(!dog.lockedOn){
        // Only avoid walls/objects within 100px
        const nearDist=castRay(dog.x,dog.y,dog.headAngle,100,fovHR,nearCars);
        const oC=nearDist<100?estimateFovOpenness(dog.x,dog.y,dog.headAngle,halfFov,FOV_DIST,fovHR,nearCars):FOV_DIST;
        if(oC<FOV_DIST*0.75&&nearDist<100){
          // Search ±90° in small steps to find most open nearby angle
          let bestAngle=dog.headAngle, bestOpen=oC;
          const STEPS=12, RANGE=Math.PI/2;
          for(let s=1;s<=STEPS;s++){
            for(const sign of[-1,1]){
              const a=dog.headAngle+sign*(s/STEPS)*RANGE;
              const o=estimateFovOpenness(dog.x,dog.y,a,halfFov,FOV_DIST,fovHR,nearCars);
              if(o>bestOpen){bestOpen=o;bestAngle=a;}
            }
          }
          // Steer headAngle toward best at constant angular speed (2 rad/s)
          let diff=bestAngle-dog.headAngle;
          while(diff>Math.PI)diff-=Math.PI*2;
          while(diff<-Math.PI)diff+=Math.PI*2;
          const maxStep=2.0*dt; // max 2 radians/sec — smooth but responsive
          dog.headAngle+=Math.sign(diff)*Math.min(Math.abs(diff),maxStep);
          dog.scanAngle=dog.headAngle;
        }
      }

      // ── Build FOV polygon ────────────────────────────────────────────────────
      // Add player as a FOV-blocking obstacle
      const playerRect=[{x:player.x-PLAYER_SIZE/2,y:player.y-PLAYER_SIZE/2,w:PLAYER_SIZE,h:PLAYER_SIZE}];
      const fovPoly=buildFovPoly(dog.x,dog.y,dog.headAngle,halfFov,FOV_DIST,[...fovHR,...playerRect],nearCars);

      // ── Enemy lock-on ────────────────────────────────────────────────────────
      // Acquire: proximity OR FOV. Maintain: range only. Release: out of range.
      let scared=false,scaredEnemy=null;
      if(dog.lockedEnemyIdx>=0){
        const e=enemies[dog.lockedEnemyIdx];
        const ex=e.x-Math.round((e.x-dog.x)/TOTAL_W)*TOTAL_W;
        const ey=e.y-Math.round((e.y-dog.y)/TOTAL_H)*TOTAL_H;
        const d2=(ex-dog.x)**2+(ey-dog.y)**2;
        const inProx=d2<=PROXIMITY_LOCK**2;
        const inFov=pointInPoly(ex,ey,fovPoly);
        if(d2<=FOV_DIST**2){
          // Keep lock by range alone — always scared while tracking
          dog.lockedOn=true;
          dog.scanAngle=Math.atan2(ey-dog.y,ex-dog.x);
          scared=true;scaredEnemy={x:ex,y:ey};
        }else{
          // Out of range (condition B) — release lock
          dog.lockedOn=false;dog.lockedEnemyIdx=-1;
          if(playerMoving){dog.scanAngle=dog.travelAngle;dog.scanTimer=0;}
        }
      }
      // Check all enemies: proximity overrides existing lock, FOV acquires new lock
      for(let i=0;i<enemies.length;i++){
        const e=enemies[i];
        const ex=e.x-Math.round((e.x-dog.x)/TOTAL_W)*TOTAL_W;
        const ey=e.y-Math.round((e.y-dog.y)/TOTAL_H)*TOTAL_H;
        const d2=(ex-dog.x)**2+(ey-dog.y)**2;
        if(d2<=PROXIMITY_LOCK**2){
          scared=true;scaredEnemy={x:ex,y:ey};
          dog.lockedOn=true;dog.lockedEnemyIdx=i;
          dog.scanAngle=Math.atan2(ey-dog.y,ex-dog.x);
          break;
        }
        if(!dog.lockedOn&&pointInPoly(ex,ey,fovPoly)){
          scared=true;scaredEnemy={x:ex,y:ey};
          dog.lockedOn=true;dog.lockedEnemyIdx=i;
          dog.scanAngle=Math.atan2(ey-dog.y,ex-dog.x);
        }
      }

      // ── Angry neighbor ───────────────────────────────────────────────────────
      const nb=state.neighbor;
      if(dog.stopped&&isLawn(dog.x,dog.y)&&nb.state==='hidden'&&!state.nbArmed){
        state.nbArmed=true;
        const inBack=isBackyard(dog.x,dog.y);
        // Back yard: always triggers. Front yard: starts 50%, +10% per poop, max 100%
        const triggerChance=inBack?1.0:Math.min(1.0,0.5+(state.poopCount||0)*0.1);
        if(Math.random()<triggerChance){
          const door=findNearestHouseDoor(dog.x,dog.y);
          if(door){nb.x=door.x;nb.y=door.y;nb.doorX=door.x;nb.doorY=door.y;nb.bounceT=0;nb.chaseTimer=2.0;nb.state='bouncing';nb.path=null;nb.pathTimer=0;nb.chasePath=null;}
        }
      }
      if(!dog.stopped)state.nbArmed=false;
      if(!dog.stopped&&nb.state!=='hidden'&&nb.state!=='returning'&&nb.state!=='doorpause'&&nb.scaredTimer<=0){
        nb.state='returning';nb.path=null;nb.pathTimer=0;
      }
      if(nb.state==='bouncing'){nb.bounceT+=dt*8;nb.chaseTimer-=dt;if(nb.chaseTimer<=0)nb.state='chasing';}
      if(nb.state==='chasing'){
        nb.bounceT+=dt*8;
        const nbHR=nearbyHouseRects(nb.x,nb.y,BLOCK*1.5);
        const nbCars=nearestCopyCars(cars,nb.x,nb.y);
        const stopDist=PLAYER_SIZE*2;
        const ddx=dog.x-nb.x,ddy=dog.y-nb.y;
        const distToDog=Math.sqrt(ddx*ddx+ddy*ddy);
        if(distToDog>stopDist){
          const step=ENEMY_SPEED*1.5*dt;
          // If direct path to dog is clear, walk straight — no A* corner routing
          const useDirect=nbIsClear(nb.x+ddx/distToDog*NB_RADIUS*2,nb.y+ddy/distToDog*NB_RADIUS*2,nbHR,nbCars);
          if(useDirect){
            nb.x+=ddx/distToDog*step;nb.y+=ddy/distToDog*step;
            nb.path=null; // clear any stale A* path
          } else {
            // Blocked — use A*
            nb.pathTimer=(nb.pathTimer||0)-dt;
            if(!nb.path||nb.pathTimer<=0){
              nb.path=nbFindPath(nb.x,nb.y,dog.x,dog.y,nbHR,nbCars);
              nb.pathTimer=0.5;
            }
            if(nb.path&&nb.path.length>1){
              const wp=nb.path[1];
              const wdx=wp.x-nb.x,wdy=wp.y-nb.y,wd=Math.sqrt(wdx*wdx+wdy*wdy);
              if(wd<=step){nb.x=wp.x;nb.y=wp.y;nb.path.shift();}
              else{nb.x+=wdx/wd*step;nb.y+=wdy/wd*step;}
            }
          }
          // Record breadcrumb trail for return path (every NB_GRID px)
          if(!nb.chasePath)nb.chasePath=[{x:nb.doorX,y:nb.doorY}];
          const last=nb.chasePath[nb.chasePath.length-1];
          if((nb.x-last.x)**2+(nb.y-last.y)**2>=NB_GRID**2)
            nb.chasePath.push({x:nb.x,y:nb.y});
        }
      }
      if(nb.state==='returning'){
        nb.bounceT=0;
        // Build return path once when entering this state
        if(!nb.path){
          const doorDist=(nb.x-nb.doorX)**2+(nb.y-nb.doorY)**2;
          // If already close to door, go directly — skip any routing
          if(doorDist<=NB_GRID*NB_GRID*4){
            nb.path=[{x:nb.x,y:nb.y},{x:nb.doorX,y:nb.doorY}];
          } else if(nb.chasePath&&nb.chasePath.length>1){
            // Reverse the chase path
            nb.path=[...nb.chasePath].reverse();
            nb.path[nb.path.length-1]={x:nb.doorX,y:nb.doorY};
            // If first waypoint is farther than door, trim it and go direct
            if(nb.path.length>1){
              const wp=nb.path[1];
              const wpDist=(nb.x-wp.x)**2+(nb.y-wp.y)**2;
              if(wpDist>doorDist) nb.path=[{x:nb.x,y:nb.y},{x:nb.doorX,y:nb.doorY}];
            }
          } else {
            const bx=Math.floor(nb.doorX/BLOCK)*BLOCK, by=Math.floor(nb.doorY/BLOCK)*BLOCK;
            nb.path=nbPerimeterPath(nb.x,nb.y,nb.doorX,nb.doorY,bx,by);
          }
        }
        const step=ENEMY_SPEED*2*dt;
        if(nb.path.length>1){
          // Move toward next waypoint
          const wp=nb.path[1];
          const wdx=wp.x-nb.x,wdy=wp.y-nb.y,wd=Math.sqrt(wdx*wdx+wdy*wdy);
          if(wd<=step){nb.x=wp.x;nb.y=wp.y;nb.path.shift();}
          else{nb.x+=wdx/wd*step;nb.y+=wdy/wd*step;}
        } else if(nb.path.length===1){
          // Move toward final waypoint (the door)
          const wp=nb.path[0];
          const wdx=wp.x-nb.x,wdy=wp.y-nb.y,wd=Math.sqrt(wdx*wdx+wdy*wdy);
          if(wd<=step){
            nb.x=nb.doorX;nb.y=nb.doorY;
            nb.state='doorpause';nb.doorPauseTimer=1.0;nb.path=null;
          } else {
            nb.x+=wdx/wd*step;nb.y+=wdy/wd*step;
          }
        }
      }
      if(nb.state==='doorpause'){nb.doorPauseTimer-=dt;if(nb.doorPauseTimer<=0)nb.state='hidden';}
      // Neighbor scare (chasing only)
      if(nb.state==='chasing'||nb.state==='returning'){
        const nbEx=nb.x-Math.round((nb.x-dog.x)/TOTAL_W)*TOTAL_W;
        const nbEy=nb.y-Math.round((nb.y-dog.y)/TOTAL_H)*TOTAL_H;
        const nbD2=(nbEx-dog.x)**2+(nbEy-dog.y)**2;
        if(nbD2<=FOV_DIST**2){
          dog.lockedOn=true;dog.lockedEnemyIdx=-2;
          if(!dog.stopped)dog.scanAngle=Math.atan2(nbEy-dog.y,nbEx-dog.x);
        }else if(dog.lockedEnemyIdx===-2){dog.lockedOn=false;dog.lockedEnemyIdx=-1;}
        if(nb.state==='chasing'&&(nbD2<=PROXIMITY_LOCK**2||pointInPoly(nbEx,nbEy,fovPoly))){
          scared=true;scaredEnemy={x:nbEx,y:nbEy};
          state.bh=0;dog.stopped=false;
          if(nb.scaredTimer<=0)nb.scaredTimer=2.0;
        }
      }else if(dog.lockedEnemyIdx===-2){dog.lockedOn=false;dog.lockedEnemyIdx=-1;}
      if(nb.scaredTimer>0){nb.scaredTimer-=dt;if(nb.scaredTimer<=0){nb.scaredTimer=0;nb.state='returning';nb.path=null;nb.pathTimer=0;}}
      state.scared=scared;

      // ── BH meter ─────────────────────────────────────────────────────────────
      if(scared){
        state.bh=0;dog.stopped=false;
        if(!state.wasScaredLastFrame){dog.jumpV=DOG_SIZE*6;} // one-shot jump on transition
        state.wasScaredLastFrame=true;
        if(scaredEnemy){dog.lastScaredAngle=Math.atan2(scaredEnemy.y-dog.y,scaredEnemy.x-dog.x);dog.scaredTrackTimer=1.5;}
      }else{
        state.wasScaredLastFrame=false;
        if(isGreen(dog.x,dog.y))state.bh=Math.min(1,state.bh+BH_FILL_RATE*dt);
      }
      if(!dog.stopped&&state.bh>=0.5&&isGreen(dog.x,dog.y))dog.stopped=true;

      // ── Win ──────────────────────────────────────────────────────────────────
      if(dog.stopped&&state.bh>=1.0){
        scoreAccum++;
        setMessage(`💩 SUCCESS! Score: ${scoreAccum}`);
        setTimeout(()=>setMessage(null),2000);
        // Keep player/dog/camera position — just add more enemies and reset dog state
        const newCount=Math.max(8,8+scoreAccum*4);
        const newEnemies=generateEnemies(newCount);
        state.enemies=newEnemies;
        state.bh=0;
        dog.stopped=false;
        dog.vx=0;dog.vy=0;
        dog.treatTimer=0;dog.treatPhase='';
        state.neighbor={state:'hidden',x:0,y:0,doorX:0,doorY:0,bounceT:0,chaseTimer:0,scaredTimer:0,doorPauseTimer:0,path:null,pathTimer:0,chasePath:null};
        state.nbArmed=false;
        state.wasStoppedLastFrame=false;
        state.poopCount=(state.poopCount||0)+1;
        state.timeLeft=5*60;
      }

      // ── Rope ─────────────────────────────────────────────────────────────────
      const midX=(player.x+dog.x)/2,midY=(player.y+dog.y)/2;
      const ropeHR=nearbyHouseRects(midX,midY,LEASH_MAX+200);
      const ropeCars=nearestCopyCars(cars,midX,midY).filter(c=>{
        const cx=c.x+c.w/2,cy=c.y+c.h/2;
        return ropeDist(cx,cy,player.x,player.y)<LEASH_MAX+200||ropeDist(cx,cy,dog.x,dog.y)<LEASH_MAX+200;
      });
      const ropePath=buildRopePath(player.x,player.y,dog.x,dog.y,[...ropeHR,...ropeCars]);

      // ── Draw ─────────────────────────────────────────────────────────────────
      ctx.clearRect(0,0,canvas.width,canvas.height);
      ctx.save();
      ctx.translate(-Math.round(camera.x),-Math.round(camera.y));

      // Background tiles
      if(tileImgRef.current){
        const img=tileImgRef.current;
        const s0x=Math.floor(camera.x/BLOCK)-1,s1x=Math.ceil((camera.x+canvas.width)/BLOCK)+1;
        const s0y=Math.floor(camera.y/BLOCK)-1,s1y=Math.ceil((camera.y+canvas.height)/BLOCK)+1;
        for(let bx=s0x;bx<=s1x;bx++)for(let by=s0y;by<=s1y;by++)
          ctx.drawImage(img,0,0,BLOCK,BLOCK,bx*BLOCK,by*BLOCK,BLOCK,BLOCK);
      }

      // FOV cone
      if(fovPoly.length>2){
        ctx.save();
        ctx.beginPath();ctx.moveTo(fovPoly[0].x,fovPoly[0].y);
        for(let i=1;i<fovPoly.length;i++)ctx.lineTo(fovPoly[i].x,fovPoly[i].y);
        ctx.closePath();ctx.clip();
        const grad=ctx.createRadialGradient(dog.x,dog.y,0,dog.x,dog.y,FOV_DIST);
        grad.addColorStop(0,'rgba(255,255,160,0.55)');
        grad.addColorStop(0.4,'rgba(255,255,100,0.30)');
        grad.addColorStop(1,'rgba(255,240,60,0.0)');
        ctx.fillStyle=grad;ctx.fill();ctx.restore();
      }

      // Cars
      ctx.fillStyle='#5588dd';
      const vcx=camera.x+canvas.width/2,vcy=camera.y+canvas.height/2;
      for(const car of cars){
        const wx=car.x-Math.round((car.x+car.w/2-vcx)/TOTAL_W)*TOTAL_W;
        const wy=car.y-Math.round((car.y+car.h/2-vcy)/TOTAL_H)*TOTAL_H;
        if(wx-camera.x<-200||wx-camera.x>canvas.width+200)continue;
        if(wy-camera.y<-200||wy-camera.y>canvas.height+200)continue;
        ctx.fillRect(wx,wy,car.w,car.h);
      }

      // Enemies
      ctx.fillStyle='#dd2222';
      for(const e of enemies){
        const wx=e.x-Math.round((e.x-vcx)/TOTAL_W)*TOTAL_W;
        const wy=e.y-Math.round((e.y-vcy)/TOTAL_H)*TOTAL_H;
        if(wx-camera.x<-100||wx-camera.x>canvas.width+100)continue;
        ctx.fillRect(wx-ENEMY_SIZE/2,wy-ENEMY_SIZE/2,ENEMY_SIZE,ENEMY_SIZE);
      }

      // Neighbor
      if(nb.state!=='hidden'){
        const bounceOff=Math.abs(Math.sin(nb.bounceT))*PLAYER_SIZE*0.5;
        ctx.fillStyle='#dd2222';
        ctx.fillRect(nb.x-PLAYER_SIZE/2,nb.y-PLAYER_SIZE/2-bounceOff,PLAYER_SIZE,PLAYER_SIZE);
      }

      // Rope/leash
      ctx.beginPath();ctx.moveTo(ropePath[0].x,ropePath[0].y);
      for(let i=1;i<ropePath.length;i++)ctx.lineTo(ropePath[i].x,ropePath[i].y);
      ctx.strokeStyle='#ff88cc';ctx.lineWidth=2;ctx.stroke();

      // Dog
      ctx.fillStyle=dog.stopped?'#ffffcc':'#ffffff';
      ctx.fillRect(dog.x-DOG_SIZE/2,dog.y-DOG_SIZE/2-dog.jumpY,DOG_SIZE,DOG_SIZE);

      // Player
      ctx.fillStyle='#2255ff';
      ctx.fillRect(player.x-PLAYER_SIZE/2,player.y-PLAYER_SIZE/2,PLAYER_SIZE,PLAYER_SIZE);

      ctx.restore();

      // HUD
      ctx.fillStyle='rgba(0,0,0,0.60)';ctx.fillRect(10,10,232,36);
      ctx.fillStyle='#ffffff';ctx.font='bold 13px monospace';
      ctx.fillText('POOP, ALREADY!  •  WASD / Arrows',18,32);
      ctx.fillStyle='rgba(0,0,0,0.60)';ctx.fillRect(10,52,100,28);
      ctx.fillStyle='#ffdd44';ctx.font='bold 14px monospace';
      ctx.fillText(`SCORE: ${scoreAccum}`,18,70);
      // Treats display
      ctx.fillStyle='rgba(0,0,0,0.60)';ctx.fillRect(10,86,160,24);
      ctx.fillStyle='#ffaaff';ctx.font='bold 12px monospace';
      ctx.fillText(`TREATS: ${state.treats} [SPACE]`,18,103);
      if(dog.treatPhase==='eating'&&dog.treatTimer>0){
        ctx.fillStyle='rgba(0,0,0,0.5)';ctx.fillRect(canvas.width/2-100,canvas.height-68,200,24);
        ctx.fillStyle='#ffaaff';ctx.font='bold 12px monospace';ctx.textAlign='center';
        ctx.fillText('🦴 Good dog! Eating treat...',canvas.width/2,canvas.height-51);
        ctx.textAlign='left';
      }

      // Butthole meter
      const MCX=canvas.width-62,MCY=62,MR=56;
      ctx.beginPath();ctx.arc(MCX,MCY,MR,0,Math.PI*2);ctx.fillStyle='#ff88bb';ctx.fill();
      const innerR=Math.max((MR-4)*0.05,(MR-4)*state.bh);
      ctx.beginPath();ctx.arc(MCX,MCY,innerR,0,Math.PI*2);ctx.fillStyle='#5c3010';ctx.fill();
      ctx.fillStyle='#ffffff';ctx.font='bold 11px monospace';ctx.textAlign='center';
      ctx.fillText('BUTTHOLE',MCX,MCY+MR+14);ctx.textAlign='left';

      // Squatting message
      if(dog.stopped&&!scared){
        ctx.fillStyle='rgba(0,0,0,0.5)';ctx.fillRect(canvas.width/2-120,canvas.height-40,240,26);
        ctx.fillStyle='#aaffaa';ctx.font='bold 12px monospace';ctx.textAlign='center';
        ctx.fillText('🐕 Dog is squatting... keep it calm!',canvas.width/2,canvas.height-22);
        ctx.textAlign='left';
      }

      // Timer bar
      {
        const BH=14,BY=canvas.height-BH-6,BX=10,SW=20,BW=canvas.width-BX*2-SW-6;
        const fill=1-(state.timeLeft/(5*60));
        ctx.fillStyle='rgba(0,0,0,0.55)';ctx.fillRect(BX-2,BY-2,BW+4+SW+8,BH+4);
        ctx.fillStyle='#333';ctx.fillRect(BX,BY,BW,BH);
        const r=Math.round(Math.min(255,fill*2*255)),g=Math.round(Math.min(255,(1-fill)*2*255));
        ctx.fillStyle=`rgb(${r},${g},0)`;ctx.fillRect(BX,BY,BW*fill,BH);
        ctx.font='14px monospace';ctx.fillText('💀',BX+BW+6,BY+BH-1);
        const mins=Math.floor(state.timeLeft/60),secs=Math.floor(state.timeLeft%60);
        ctx.fillStyle='#ffffff';ctx.font='bold 10px monospace';ctx.textAlign='center';
        ctx.fillText(`${mins}:${String(secs).padStart(2,'0')}`,BX+BW/2,BY+BH-2);
        ctx.textAlign='left';
      }

      animRef.current=requestAnimationFrame(loop);
    }

    animRef.current=requestAnimationFrame(loop);
    return()=>{cancelAnimationFrame(animRef.current);window.removeEventListener('keydown',onKeyDown);window.removeEventListener('keyup',onKeyUp);};
  },[ready]);

  return(
    <div style={{display:'flex',flexDirection:'column',alignItems:'center',justifyContent:'center',minHeight:'100vh',background:'#111',fontFamily:'monospace'}}>
      <div style={{position:'relative'}}>
        <canvas ref={canvasRef} width={720} height={540} tabIndex={0}
          style={{display:'block',border:'3px solid #444',outline:'none',cursor:'none'}}/>
        {message&&(
          <div style={{position:'absolute',top:'40%',left:'50%',transform:'translate(-50%,-50%)',
            background:'rgba(0,0,0,0.82)',color:'#ffe066',fontSize:28,fontWeight:'bold',
            padding:'18px 36px',borderRadius:8,pointerEvents:'none',border:'3px solid #ffdd44',textAlign:'center'}}
          >{message}</div>
        )}
      </div>
      <p style={{color:'#888',marginTop:10,fontSize:12}}>WASD/Arrows • Red squares scare the dog • Keep them out of the cone • Reach 50% on grass then squat!</p>
    </div>
  );
}
