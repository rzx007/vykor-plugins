import {readFile,readdir,lstat} from 'node:fs/promises';
import {join,posix} from 'node:path';
import {createHash} from 'node:crypto';
import JSZip from 'jszip';
export const digest=b=>createHash('sha256').update(b).digest('hex');
export const version=/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
export function safePath(p){if(typeof p!=='string'||!p||p.includes('\\')||p.startsWith('/')||/^[a-z]:/i.test(p)||p.split('/').includes('..'))throw Error(`Unsafe path: ${p}`);return p.replace(/^\.\//,'');}
// Published clients parse source references before checking requires.host. Keep
// source paths stricter than component entrypoints, which may start with ./.
export function validateSourcePath(path){
 if(typeof path!=='string'||!path.trim()||path.length>1024||path.startsWith('/')||path.includes('\\')||path.split('/').some(part=>!part||part==='.'||part==='..'||part.includes(':')))throw Error(`Invalid source path: ${path}; use a real canonical subdirectory`);
 return path;
}
export function validateLocalPath(path){
 if(typeof path!=='string'||!/^plugins\/[a-z0-9][a-z0-9-]*$/.test(path))throw Error('Invalid localPath: use plugins/<name>');
 return path;
}
export function validateInventory(inventory,{allowLocal=true}={}){
 const ids=new Set();
 for(const p of inventory.plugins){
  if(ids.has(p.id))throw Error(`Duplicate ID ${p.id}`);ids.add(p.id);
 }
 for(const p of inventory.plugins){
  const local=Object.hasOwn(p,'localPath'),external=Object.hasOwn(p,'source');
  if(local===external)throw Error('Declare exactly one of localPath or source');
  if(local){
   if(!allowLocal)throw Error('Public source must not contain localPath');
   validateLocalPath(p.localPath);
  }else{
   if(!p.source||typeof p.source!=='object')throw Error('Invalid source');
   if(!/^[a-f0-9]{40}$/.test(p.source.commit))throw Error('Fixed commit required');
   validateSourcePath(p.source.path);
   const repository=p.source.repository;
   // Match the original string so URL normalization cannot hide ports, traversal or credentials.
   const match=typeof repository==='string'&&/^https:\/\/github\.com\/([A-Za-z0-9-]{1,39})\/([A-Za-z0-9._-]{1,100})$/.exec(repository);
   if(!match||match[0]!==repository||!/^[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*$/.test(match[1])||['.','..'].includes(match[2])||/\.git$/i.test(match[2]))throw Error('Unsupported repository: use https://github.com/OWNER/REPO');
  }
 }
}

function catalogPresentation(manifest) {
  const result = {};
  for (const key of ['displayName','description','introduction','prompts','author','license','keywords','homepage'])
    if (manifest[key] !== undefined) result[key] = manifest[key];
  if (!manifest.icon) return result;
  const icon = manifest.icon;
  if (icon.startsWith('data:')) {
    if (icon.length > 1_048_576 || !/^data:image\/(?:png|jpeg|gif|webp|avif|svg\+xml);base64,(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(icon)
      || !icon.slice(icon.indexOf(',') + 1)) throw Error('Invalid catalog icon');
    result.icon = icon;
  } else if (icon.startsWith('https:')) {
    const url = new URL(icon);
    if (url.username || url.password || url.hash || url.port && url.port !== '443') throw Error('Invalid icon URL');
    result.icon = url.href;
  } else throw Error('Invalid catalog icon: use a base64 image data URI or HTTPS URL supported by the host');
  return result;
}
// Market URLs and archive roots use a stable ASCII name. In v3 the manifest name is for display.
export function packageName(manifest) {
  const name = manifest.schemaVersion === 3 ? manifest.id.split('.').at(-1) : manifest.name;
  if (!name || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name)) throw Error('Invalid plugin package name');
  return name;
}

export async function pack(root){
 const files=new Map();let total=0;
 async function walk(rel=''){for(const name of (await readdir(join(root,rel))).sort()){if(['node_modules','.git','.plugin-data','plugin-data','.runtime','data'].includes(name))continue;const p=posix.join(rel,name);safePath(p);const stat=await lstat(join(root,p));if(stat.isSymbolicLink()||(!stat.isFile()&&!stat.isDirectory()))throw Error(`Unsupported link/file ${p}`);if(stat.isDirectory())await walk(p);else{const bytes=await readFile(join(root,p));total+=bytes.length;if(total>250*1024*1024||files.size>=5000)throw Error('Payload limit exceeded');files.set(p,bytes);}}}await walk();
 const raw=files.get('.vykor-plugin/plugin.json');if(!raw)throw Error('Missing manifest');const manifest=JSON.parse(raw);
 if (![1, 3].includes(manifest.schemaVersion) || typeof manifest.id !== 'string' || !manifest.id ||
     typeof manifest.name !== 'string' || !manifest.name.trim() || !version.test(manifest.version))
   throw Error('Invalid manifest/version');
 const name = packageName(manifest);
 const v3 = manifest.schemaVersion === 3;
 if (v3 && (manifest.displayName !== undefined || manifest.components?.desktop !== undefined || manifest.components?.apps !== undefined))
   throw Error('Use name and views in a v3 plugin manifest');
 manifest.license??=files.has('package.json')?JSON.parse(files.get('package.json')).license:undefined;if(!manifest.license||!files.get('LICENSE')?.length)throw Error('Missing license');
 function check(p){p=safePath(p);if(!files.has(p))throw Error(`Missing entrypoint/asset ${p}`);}
 function checkComponent(p,kind){
  p=safePath(p);
  if(files.has(p)){check(p);return;}
  // The host recursively loads Markdown agents and SKILL.md directories.
  // Executable/configuration components must still be actual files.
  if(['agents','skills'].includes(kind)){
   const prefix=p.endsWith('/')?p:`${p}/`;
   const entries=[...files.keys()].filter(name=>name.startsWith(prefix));
   if(entries.some(name=>kind==='agents'?/\.md$/i.test(name):/(?:^|\/)SKILL\.md$/.test(name)))return;
  }
  throw Error(`Missing or invalid ${kind} entrypoint ${p}`);
 }
 const components=manifest.components??{};
 for(const [kind,entries]of Object.entries(components)){if(kind==='desktop'){
   check(entries);
   const declaration=JSON.parse(files.get(safePath(entries)));
   if(declaration.schemaVersion!==1 || !declaration.slots || Array.isArray(declaration.slots) || typeof declaration.slots!=='object')throw Error('Invalid desktop slots');
   for(const slots of Object.values(declaration.slots)){
    if(!Array.isArray(slots))throw Error('Invalid desktop slot');
    for(const slot of slots)for(const field of ['html','image','cover'])if(slot[field]!==undefined)check(slot[field]);
   }
   continue;
  }
  if(!['skills','agents','tools','mcpServers','apps','workflows'].includes(kind)||!Array.isArray(entries))throw Error('Invalid components');for(const entry of entries){const p=typeof entry==='string'?entry:entry.entry;checkComponent(p,kind);if(['apps','mcpServers'].includes(kind)){const config=JSON.parse(files.get(safePath(p)));if(kind==='mcpServers')for(const server of Object.values(config.servers??{})){if(server.command==='node'&&server.args?.[0]&&!server.args[0].startsWith('-'))check(server.args[0]);}function visit(v,key=''){if(typeof v==='string'&&['entry','entryPoint','html','script','path'].includes(key)&&v.startsWith('./')){const local=posix.join(posix.dirname(safePath(p)),v);if(!files.has(local))check(v);}else if(Array.isArray(v))v.forEach(x=>visit(x,key));else if(v&&typeof v==='object')for(const[k,x]of Object.entries(v))visit(x,k);}visit(config);}}}
 if(manifest.icon&&!manifest.icon.startsWith('data:')&&!manifest.icon.startsWith('https:'))check(manifest.icon);
 if (v3 && manifest.views !== undefined) {
   const views = manifest.views;
   if (!views || typeof views !== 'object' || Array.isArray(views) || !Object.keys(views).length)
     throw Error('Invalid plugin views');
   for (const [id, view] of Object.entries(views)) {
     if (!view?.slot || view.html !== undefined || view.capabilities !== undefined)
       throw Error(`Invalid v3 view: ${id}`);
     for (const field of ['entry', 'image', 'cover', 'component']) if (view[field] !== undefined) check(view[field]);
     if (view.mcpApp?.server) {
       const declared = components.mcpServers?.some(file =>
         Object.hasOwn(JSON.parse(files.get(safePath(file))).servers ?? {}, view.mcpApp.server));
       if (!declared || !view.mcpApp.resourceUri?.startsWith('ui://')) throw Error(`Invalid MCP App binding: ${id}`);
     }
   }
 }
 const presentation=catalogPresentation(manifest);
 if (v3) presentation.displayName = manifest.name;
 const componentTypes = Object.entries(components).filter(([,v]) => v.length).map(([k]) => k === 'mcpServers' ? 'mcp' : k);
 if (v3 && manifest.views) componentTypes.push('desktop');
 const zip=new JSZip();for(const[p,b]of files)zip.file(`${name}/${p}`,b,{date:new Date('2000-01-01T00:00:00Z'),unixPermissions:0o100644,createFolders:false});const bytes=await zip.generateAsync({type:'nodebuffer',compression:'DEFLATE',compressionOptions:{level:9},platform:'UNIX'});if(bytes.length>100*1024*1024)throw Error('Archive limit exceeded');return {manifest,name,presentation,bytes,sha256:digest(bytes),size:bytes.length,componentTypes};
}


