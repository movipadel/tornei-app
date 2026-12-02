import sharp from 'sharp';
import {parse as parseFont} from 'opentype.js/dist/opentype.mjs';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import layout from './layout.json' with {type:'json'};
import {resolveLevel} from './levels.mjs';
export {layout};
// Explicit paths let Next.js trace the approved runtime assets into the server bundle.
const assets={
  'fonts/Lato-Bold.ttf':join(process.cwd(),'src/lib/lessonPosterV13/fonts/Lato-Bold.ttf'),
  'fonts/Montserrat-BlackItalic.ttf':join(process.cwd(),'src/lib/lessonPosterV13/fonts/Montserrat-BlackItalic.ttf'),
  'fonts/Montserrat-ExtraBold.ttf':join(process.cwd(),'src/lib/lessonPosterV13/fonts/Montserrat-ExtraBold.ttf'),
  'fonts/Montserrat-SemiBoldItalic.ttf':join(process.cwd(),'src/lib/lessonPosterV13/fonts/Montserrat-SemiBoldItalic.ttf'),
  'ASSET_PRONTI/MASTER_1080x1920.png':join(process.cwd(),'src/lib/lessonPosterV13/ASSET_PRONTI/MASTER_1080x1920.png'),
  'ASSET_PRONTI/CLAUDIO_FABBRI.png':join(process.cwd(),'src/lib/lessonPosterV13/ASSET_PRONTI/CLAUDIO_FABBRI.png'),
  'ASSET_PRONTI/ERIKA_CASTELLO.png':join(process.cwd(),'src/lib/lessonPosterV13/ASSET_PRONTI/ERIKA_CASTELLO.png'),
  'ASSET_PRONTI/LORENZO_FRAIRE.png':join(process.cwd(),'src/lib/lessonPosterV13/ASSET_PRONTI/LORENZO_FRAIRE.png'),
};
function assetPath(file) {return assets[file]??fail('ASSET','Risorsa grafica non approvata.');}
export class PosterError extends Error { constructor(code,message) {super(message);this.code=code;} }
const fail=(code,message)=>{throw new PosterError(code,message);};
export const types={
  disponibile:{title:['ALLENATI','CON ME!'],color:'#00C9EC',description:'Approfitta di questa disponibilità per allenarti da solo o con i tuoi amici!'},
  gruppo:{title:['UNISCITI','AL GRUPPO!'],color:'#ED00B5',description:'Unisciti al gruppo e migliora il tuo padel divertendoti!'},
  tema:{title:['FOCUS','TECNICO'],color:'#829AFF'},
  guidata:{title:['PARTITA','GUIDATA'],color:'#FFB340',description:"3 partecipanti + l’istruttore, che gioca un set in coppia con ognuno."}
};
const formatter=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Rome',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
export function romeParts(ms) {
  const p=Object.fromEntries(formatter.formatToParts(ms).map(p=>[p.type,p.value]));
  return {date:`${p.year}-${p.month}-${p.day}`,time:`${p.hour}:${p.minute}`,hour:Number(p.hour)};
}
export function resolveStart(date,time,offset) {
  if(typeof date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(date)||typeof time!=='string'||!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) fail('DATA_ORA','Data o ora non valida: usare YYYY-MM-DD e HH:MM.');
  const nominal=Date.parse(date+'T'+time+':00Z');
  if(!Number.isFinite(nominal)||new Date(nominal).toISOString().slice(0,10)!==date) fail('DATA','Data inesistente.');
  const candidates=[];
  for(let h=-14;h<=14;h++) {const ms=nominal+h*3600000,p=romeParts(ms);if(p.date===date&&p.time===time)candidates.push(ms);}
  if(offset!==undefined) {
    if(!/^\+[01]\d:[0-5]\d$/.test(offset)) fail('OFFSET','Offset non valido.');
    const ms=Date.parse(date+'T'+time+':00'+offset);
    if(!candidates.includes(ms)) fail('OFFSET','Offset incompatibile con Europe/Rome.');
    return ms;
  }
  if(candidates.length!==1) fail('ORA_LEGALE',candidates.length?'Ora ambigua al cambio ora: specificare offset +02:00 o +01:00.':'Ora inesistente per cambio ora legale.');
  return candidates[0];
}
function clean(value,label,max,required=true) {
  if(value===undefined&&!required)return undefined;
  if(typeof value!=='string'||!value.trim()||[...value].length>max||/[\u0000-\u001f\u007f]/u.test(value))fail('TESTO',`${label}: richiesto testo da 1 a ${max} caratteri, senza caratteri di controllo.`);
  return value.trim().replace(/\s+/gu,' ');
}
export function prepare(input,{now=Date.now(),photoBytes}={}) {
  if(!input||typeof input!=='object')fail('INPUT','Oggetto lezione richiesto.');
  now=typeof now==='function'?now():now;
  if(!Number.isFinite(now))fail('CLOCK','Orologio non valido.');
  const type=Object.hasOwn(types,input.tipologia)?types[input.tipologia]:null;
  const approvedTeacher=Object.hasOwn(layout.teachers,input.maestro)?layout.teachers[input.maestro]:null;
  if(!type||(!approvedTeacher&&!(photoBytes instanceof Uint8Array&&photoBytes.length)))fail('TIPO_MAESTRO','Tipologia o fotografia del maestro non riconosciuta.');
  // The approved bundled-photo branch remains unchanged; dynamic photos use its
  // standard position and are checked against the same text collision bounds.
  const fullName=input.teacherFullName===undefined?undefined:clean(input.teacherFullName,'Maestro',100);
  const nameParts=fullName?.split(' ');
  if((!approvedTeacher&&!nameParts)|| (nameParts&&nameParts.length<2))fail('TESTO','Nome e cognome del maestro richiesti.');
  const baseTeacher=approvedTeacher??{x:500,y:260,height:1425,first:'',last:'',qualification:''};
  const teacher={...baseTeacher,
    first:(nameParts?.[0]??baseTeacher.first).toLocaleUpperCase('it-IT'),
    last:(nameParts?.slice(1).join(' ')??baseTeacher.last).toLocaleUpperCase('it-IT'),
    qualification:input.teacherQualification===undefined?baseTeacher.qualification:clean(input.teacherQualification,'Qualifica',120).toUpperCase()};
  if(!teacher.qualification)fail('TESTO','Qualifica del maestro richiesta.');
  const start=resolveStart(input.data,input.inizio,input.offset);
  if(start<now)fail('TRASCORSA','La lezione è già iniziata: locandina promozionale non consentita.');
  if(!Number.isInteger(input.durata)||input.durata<15||input.durata>480)fail('DURATA','Durata richiesta: da 15 a 480 minuti interi.');
  const end=start+input.durata*60000, endParts=romeParts(end);
  const venue=clean(input.sede,'Sede',40);
  let level;try{level=resolveLevel(input.livello);}catch(e){fail('LIVELLO',e.message);}
  const group=input.gruppo===undefined||input.gruppo===null?undefined:input.gruppo;
  if(group!==undefined&&!['maschile','femminile','misto'].includes(group))fail('GRUPPO','Gruppo non valido: usare maschile, femminile, misto oppure omettere il campo.');
  const theme=clean(input.tema,'Tema tecnico',180,input.tipologia==='tema');
  const custom=clean(input.descrizione,'Descrizione',180,false);
  const places=input.posti;
  if(places===undefined&&input.tipologia!=='disponibile')fail('POSTI','Numero di posti richiesto per questa tipologia.');
  if(places!==undefined&&(!Number.isInteger(places)||places<1||places>(input.tipologia==='guidata'?3:99)))fail('POSTI','Posti non validi; partita guidata: massimo 3.');
  const current=romeParts(now),days=Math.round((Date.parse(input.data+'T12:00Z')-Date.parse(current.date+'T12:00Z'))/86400000);
  const lessonHour=romeParts(start).hour;
  const reinforcement=days===0?(lessonHour<12?'STAMATTINA':lessonHour<18?'OGGI POMERIGGIO':'STASERA'):days===1?'DOMANI':'';
  const dateText=new Intl.DateTimeFormat('it-IT',{timeZone:'Europe/Rome',weekday:'long',day:'numeric',month:'long',...(input.data.slice(0,4)!==current.date.slice(0,4)?{year:'numeric'}:{})}).format(start).toUpperCase();
  return {type,teacher,start,end,dateText,reinforcement,description:custom??(input.tipologia==='tema'?theme:type.description),venue:venue.toUpperCase(),level,group:group?.toUpperCase(),
    time:`${input.inizio} – ${endParts.time}${endParts.date!==input.data?' (+1 giorno)':''}`,
    availability:places===undefined?'LEZIONE DA\nORGANIZZARE':`${places} ${places===1?'POSTO':'POSTI'}\n${places===1?'DISPONIBILE':'DISPONIBILI'}`};
}
const fontPromises=new Map();
async function getFont(file=layout.font) {
  if(!fontPromises.has(file))fontPromises.set(file,readFile(assetPath(file)).then(b=>parseFont(b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength))));
  return fontPromises.get(file);
}
function width(font,text,size) {return font.getAdvanceWidth(text,size,{kerning:true});}
function pathData(path) {
  return path.commands.map(c=>c.type+' '+(c.type==='Z'?[]:c.type==='Q'?[c.x1,c.y1,c.x,c.y]:c.type==='C'?[c.x1,c.y1,c.x2,c.y2,c.x,c.y]:[c.x,c.y]).map(n=>n.toFixed(4)).join(' ')).join(' ');
}
function linesFor(font,text,size,maxWidth) {
  const lines=[];
  for(const para of text.split('\n')) {
    let line='';for(const word of para.split(' ')) {
      if(width(font,word,size)>maxWidth)return null;
      if(line&&width(font,line+' '+word,size)>maxWidth){lines.push(line);line=word;}else line+=(line?' ':'')+word;
    } lines.push(line);
  } return lines;
}
function textSvg(font,text,box,color,id,bounds,{single=false}={}) {
  for(const c of text.replaceAll('\n',''))if(c!==' '&&!font.charToGlyphIndex(c))fail('GLIFO',`Carattere non supportato: ${c}`);
  for(let size=box.size;size>=box.min;size--) {
    const lines=single?[text]:linesFor(font,text,size,box.width);if(!lines)continue;
    const paths=lines.map(t=>font.getPath(t,0,0,size,{kerning:true})),bb=paths.map(p=>p.getBoundingBox());
    const leading=size*(box.leading??1.15),height=(lines.length-1)*leading+Math.max(...bb.map(b=>b.y2-b.y1));
    if(height>box.height||bb.some(b=>b.x2-b.x1>box.width))continue;
    return paths.map((p,i)=>{const b=bb[i],x=box.x,y=box.y+i*leading;
      bounds.push({id,text:lines[i],color,size,x,y,width:b.x2-b.x1,height:b.y2-b.y1});
      return `<path fill="${color}" transform="translate(${x-b.x1} ${y-b.y1})" d="${pathData(p)}"/>`;
    }).join('');
  }
  fail('TESTO_NON_ENTRA',`${id}: il testo non entra nell’area prevista a dimensione leggibile; accorciarlo.`);
}
function combinedAudienceSvg(font,level,group,bounds){
  const box=layout.audienceCombined,pairs=[['LIVELLO',level],['GRUPPO',group]];
  for(let size=box.size;size>=box.min;size--){
    const full=pairs.map(([label,value])=>font.getPath(label+' '+value,0,0,size).getBoundingBox());
    if(full.some(b=>b.x2-b.x1>box.width))continue;
    const leading=size*box.leading;
    if(leading+Math.max(...full.map(b=>b.y2-b.y1))>box.height)continue;
    return pairs.map(([label,value],i)=>{
      const x=box.x-full[i].x1,baseline=box.y+i*leading-full[i].y1;
      return [[label,x,layout.colors.white],[value,x+width(font,label+' ',size),layout.colors.cyan]].map(([text,left,color])=>{
        const path=font.getPath(text,left,baseline,size),b=path.getBoundingBox();
        bounds.push({id:'audienceCombined',text,color,size,x:b.x1,y:b.y1,width:b.x2-b.x1,height:b.y2-b.y1});
        return `<path fill="${color}" d="${pathData(path)}"/>`;
      }).join('');
    }).join('');
  }
  fail('TESTO_NON_ENTRA','Livello e gruppo non entrano nella quinta area a dimensione leggibile.');
}
export function fadeTerminalAlpha(data,info,top,{start,end}) {
  for(let y=0;y<info.height;y++) {
    const u=Math.max(0,Math.min(1,(y+top-start)/(end-start)));
    const opacity=1-u*u*(3-2*u);
    if(u===0)continue;
    for(let x=0;x<info.width;x++){const i=(y*info.width+x)*4+3;data[i]=Math.round(data[i]*opacity);}
  }
}
export async function renderPoster(input,context={}) {
  const plan=prepare(input,context),font=await getFont(),bounds=[];
  const black=await getFont(layout.fonts.black),heavy=await getFont(layout.fonts.heavy),italic=await getFont(layout.fonts.italic);
  const white=layout.colors.white,cyan=layout.colors.cyan;
  let svg='';
  const add=(id,text,color=white,opts)=>{const chosen=['title1','title2','availability'].includes(id)?black:id==='description'?italic:['date','reinforcement','time','timePrefix','levelLabel','levelValue'].includes(id)?heavy:font;svg+=textSvg(chosen,text,layout[id],color,id,bounds,opts);};
  add('title1',plan.type.title[0],white,{single:true});add('title2',plan.type.title[1],plan.type.color,{single:true});
  const titleEnd=bounds.at(-1),dot=layout.titleDot;
  if(!plan.type.title[1].endsWith('!')&&titleEnd.x+titleEnd.width+dot.gap+dot.radius*2<=layout.title2.x+layout.title2.width){
    const x=titleEnd.x+titleEnd.width+dot.gap,y=titleEnd.y+titleEnd.height-dot.radius*2;
    svg+=`<circle cx="${x+dot.radius}" cy="${y+dot.radius}" r="${dot.radius}" fill="#ED00B5"/>`;
    bounds.push({id:'title2',text:'•',color:'#ED00B5',x,y,width:dot.radius*2,height:dot.radius*2});
  }
  add('con','CON');
  // Measure first and last name together, then draw both with the same baseline.
  const full=plan.teacher.first+' '+plan.teacher.last,box=layout.name;
  let size=box.size;while(size>=box.min&&black.getPath(full,0,0,size).getBoundingBox().x2>box.width)size--;
  if(size<box.min)fail('NOME','Nome troppo lungo.');
  const fullBox=black.getPath(full,0,0,size).getBoundingBox(),baseline=box.y-fullBox.y1,nameX=box.x-fullBox.x1;
  for(const [text,x,color] of [[plan.teacher.first,nameX,white],[plan.teacher.last,nameX+width(black,plan.teacher.first+' ',size),cyan]]) {
    const path=black.getPath(text,x,baseline,size),b=path.getBoundingBox();bounds.push({id:'name',text,color,size,x:b.x1,y:b.y1,width:b.x2-b.x1,height:b.y2-b.y1});svg+=`<path fill="${color}" d="${pathData(path)}"/>`;
  }
  add('qualification',plan.teacher.qualification,white,{single:true});add('description',plan.description);
  const centered=(row,draw)=>{
    const start=bounds.length,offset=svg.length;draw();
    const group=bounds.slice(start),top=Math.min(...group.map(b=>b.y)),bottom=Math.max(...group.map(b=>b.y+b.height));
    const dy=layout.infoRows[row].centerY-(top+bottom)/2;
    for(const b of group){b.y+=dy;b.row=row;}
    svg=svg.slice(0,offset)+`<g transform="translate(0 ${dy})">`+svg.slice(offset)+'</g>';
  };
  centered('date',()=>{if(plan.reinforcement)add('reinforcement',plan.reinforcement,white);add('date',plan.dateText,cyan);});
  centered('time',()=>{add('timePrefix','ORE',white,{single:true});add('time',plan.time,cyan);});
  centered('venue',()=>add('venue',plan.venue));
  centered('availability',()=>add('availability',plan.availability,plan.type.color));
  if(plan.level||plan.group){
    centered('level',()=>{
      if(plan.level&&plan.group)svg+=combinedAudienceSvg(heavy,plan.level,plan.group,bounds);
      else {add('levelLabel',plan.level?'LIVELLO':'GRUPPO',white);add('levelValue',plan.level??plan.group,cyan);}
    });
    if(!plan.group){
      const {cx,cy,rings,stroke,color}=layout.levelIcon;
      svg+=`<g fill="none" stroke="${color}" stroke-width="${stroke}">${rings.map(r=>`<circle cx="${cx}" cy="${cy}" r="${r}"/>`).join('')}</g><circle cx="${cx}" cy="${cy}" r="5" fill="${color}"/>`;
    }
  }
  const overlay=Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1920">${svg}</svg>`);
  const master=await readFile(assetPath('ASSET_PRONTI/MASTER_1080x1920.png'));
  const levelLayers=[];
  if(plan.level||plan.group){
    // Reuse the approved cyan outer ring and separator pixels from the master.
    // Only the inner target glyph is new; neither original source is modified.
    const icon=layout.levelIcon;
    const {data:ring,info:ringInfo}=await sharp(master).extract(icon.source).ensureAlpha().raw().toBuffer({resolveWithObject:true});
    for(let y=0;y<ringInfo.height;y++)for(let x=0;x<ringInfo.width;x++){
      const d=Math.hypot(x-(ringInfo.width-1)/2,y-(ringInfo.height-1)/2);
      const i=(y*ringInfo.width+x)*4;
      if(d>icon.ringOuter)ring[i+3]=0;
      else if(d<icon.ringInner){
        // The group glyph is the existing people icon, copied only as cyan ink.
        if(!plan.group||ring[i+1]-ring[i]<=40||ring[i+2]<=80)ring[i+3]=0;
      }
    }
    levelLayers.push({input:await sharp(ring,{raw:ringInfo}).png().toBuffer(),left:icon.left,top:icon.top});
    const {data:separator,info:separatorInfo}=await sharp(master).extract(layout.levelSeparator.source).ensureAlpha().raw().toBuffer({resolveWithObject:true});
    // Keep only cyan separator ink: never transplant the underlying blue field
    // or the diagonal magenta geometry from the source strip.
    for(let i=0;i<separator.length;i+=4){
      const cyan=separator[i+1]-separator[i];
      separator[i+3]=separator[i+2]>80&&cyan>40?Math.min(255,Math.round((cyan-40)*255/160)):0;
    }
    levelLayers.push({input:await sharp(separator,{raw:separatorInfo}).png().toBuffer(),left:layout.levelSeparator.left,top:layout.levelSeparator.top});
  }
  const t=plan.teacher;
  const source=context.photoBytes??await readFile(assetPath('ASSET_PRONTI/'+t.file));
  const resized=await sharp(source).resize({height:t.height}).png().toBuffer();
  const pm=await sharp(resized).metadata();
  const {data:alpha,info:photoInfo}=await sharp(resized).extract({left:0,top:0,width:Math.min(pm.width,layout.width-t.x),height:Math.min(pm.height,layout.height-t.y)}).ensureAlpha().raw().toBuffer({resolveWithObject:true});
  fadeTerminalAlpha(alpha,photoInfo,t.y,layout.terminalFade[input.maestro]??layout.terminalFade.claudio);
  const photo=await sharp(alpha,{raw:photoInfo}).png().toBuffer();
  for(const b of bounds) {
    const area=b.row?{...layout[b.id],y:layout.infoRows[b.row].top,height:layout.infoRows[b.row].bottom-layout.infoRows[b.row].top}:layout[b.id];
    if(b.x<area.x-0.01||b.y<area.y-0.01||b.x+b.width>area.x+area.width+0.01||b.y+b.height>area.y+area.height+0.01)fail('CONTENIMENTO',`${b.id}: testo fuori area.`);
    for(let y=Math.max(0,Math.floor(b.y-t.y));y<Math.min(photoInfo.height,Math.ceil(b.y+b.height-t.y));y++)
      for(let x=Math.max(0,Math.floor(b.x-t.x));x<Math.min(photoInfo.width,Math.ceil(b.x+b.width-t.x));x++)
        if(alpha[(y*photoInfo.width+x)*4+3]>16)fail('SOVRAPPOSIZIONE',`${b.id}: testo sovrapposto alla fotografia; rivedere il layout.`);
  }
  // Preserve the actual banner silhouette, without an opaque rectangular matte
  // beside it: the terminal alpha now blends the legs into the original blue.
  const {data:fg,info:fgInfo}=await sharp(master).extract({left:0,top:layout.foregroundY,width:1080,height:1920-layout.foregroundY}).ensureAlpha().raw().toBuffer({resolveWithObject:true});
  for(let y=0;y<fgInfo.height;y++){
    if(y+layout.foregroundY>=layout.bannerBottom)continue;
    let left=1080,right=-1;
    for(let x=0;x<1080;x++){const i=(y*1080+x)*4;if(fg[i]>120&&fg[i+1]<70&&fg[i+2]>60){left=Math.min(left,x);right=x;}}
    for(let x=0;x<1080;x++)if(x<left-1||x>right+1)fg[(y*1080+x)*4+3]=0;
  }
  const foreground=await sharp(fg,{raw:fgInfo}).png().toBuffer();
  const jpeg=await sharp(master).composite([{input:photo,left:t.x,top:t.y},{input:foreground,left:0,top:layout.foregroundY},...levelLayers,{input:overlay,left:0,top:0}]).removeAlpha().jpeg(layout.jpeg).toBuffer();
  return {jpeg,plan,bounds};
}
