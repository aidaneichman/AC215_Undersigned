const C={cream:'#F3EEE3',paper:'#FBF8F1',navy:'#1F2A44',green:'#2E7D4F',red:'#C8452D',ochre:'#E0A526',gray:'#B8B2A6',shade:'#DCD4C3',bg:'#141C30',sh:'#0C1220'};
let _s=1;const seed=v=>{_s=v>>>0};const rnd=()=>{_s=(_s*1664525+1013904223)>>>0;return _s/4294967296};const R=(a,b)=>a+(b-a)*rnd();
function hi(id){const c=document.getElementById(id);c.width=4800;c.height=2700;c.style.cssText+=';position:absolute;left:0;top:0;width:2400px;height:1350px';const g=c.getContext('2d');g.scale(2,2);g.lineCap=g.lineJoin='round';return g}
function grain(a){const c=document.createElement('canvas');c.width=2400;c.height=1350;c.style.cssText='position:absolute;left:0;top:0';
 const x=c.getContext('2d'),im=x.createImageData(2400,600),d=im.data;let s=99;for(let i=0;i<d.length;i+=4){s=(s*1664525+1013904223)>>>0;const v=s/4294967296;d[i]=d[i+1]=d[i+2]=v>.5?255:0;d[i+3]=255*a*Math.abs(v-.5)*2}
 x.putImageData(im,0,0);document.getElementById('stage').appendChild(c)}
// person glyph: head + shoulders, centred at x,y, size s
function person(g,x,y,s,col){g.fillStyle=col;g.beginPath();g.arc(x,y-s*.42,s*.3,0,6.2832);g.fill();g.beginPath();g.moveTo(x-s*.5,y+s*.5);g.quadraticCurveTo(x-s*.5,y-s*.05,x,y-s*.05);g.quadraticCurveTo(x+s*.5,y-s*.05,x+s*.5,y+s*.5);g.closePath();g.fill()}
// N points packed in region test(x,y) with min distance d (dart throwing, shrinks d if stuck)
function pack(N,box,test,d){const P=[];let tries=0;while(P.length<N){const x=R(box[0],box[2]),y=R(box[1],box[3]);tries++;if(tries>60000){d*=.97;tries=0}
 if(!test(x,y))continue;let ok=true;for(const p of P){if((p[0]-x)**2+(p[1]-y)**2<d*d){ok=false;break}}if(ok)P.push([x,y])}return P}
// crafted mark: a figure with one hand raised (someone asking). centred x,y, size s
function asker(g,x,y,s,col){g.fillStyle=col;g.strokeStyle=col;
 g.beginPath();g.arc(x-s*.06,y-s*.36,s*.24,0,6.2832);g.fill();
 g.beginPath();g.moveTo(x-s*.46,y+s*.5);g.quadraticCurveTo(x-s*.46,y-s*.02,x-s*.06,y-s*.02);g.quadraticCurveTo(x+s*.34,y-s*.02,x+s*.34,y+s*.5);g.closePath();g.fill();
 g.lineWidth=s*.17;g.lineCap='round';g.beginPath();g.moveTo(x+s*.22,y+s*.12);g.lineTo(x+s*.44,y-s*.6);g.stroke()}
