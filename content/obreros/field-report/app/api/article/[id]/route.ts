import {env} from 'cloudflare:workers';
import {participantAccess,noAccess,sameOrigin} from '../../../access';
import {Article,initialData,newArticle} from '../../../model';

const json=(body:unknown,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'no-store'}});
const text=(value:unknown,max=30000)=>typeof value==='string'&&value.length<=max;

async function read(){const row=await env.DB!.prepare('SELECT payload,version FROM reports WHERE id = ?').bind('main').first<{payload:string;version:number}>();return row?{data:JSON.parse(row.payload),version:row.version}:{data:initialData(),version:0};}
async function notifySubmission(id:string,article:Article){
 if(!env.EMAIL||!env.NOTIFICATION_EMAIL||!env.NOTIFICATION_FROM)return;
 const escape=(value:string)=>value.replace(/[<>&"']/g,character=>({'<':'&lt;','>':'&gt;','&':'&amp;','"':'&quot;',"'":'&#39;'}[character]!));
 const author=article.authorName.trim()||`Autor ${id}`,title=article.title.trim()||`Artículo ${id}`;
 const subject=`Artículo enviado para revisión: ${title.replace(/[\r\n]+/g,' ')}`;
 const text=`${author} envió “${title}” para revisión.\n\nAbre la aplicación administrativa Mensajeros CGV, pulsa “Actualizar respuestas” y entra en “Artículo del mes”.`;
 const html=`<p><strong>${escape(author)}</strong> envió <strong>${escape(title)}</strong> para revisión.</p><p>Abre la aplicación administrativa Mensajeros CGV, pulsa <strong>Actualizar respuestas</strong> y entra en <strong>Artículo del mes</strong>.</p>`;
 await env.EMAIL.send({to:env.NOTIFICATION_EMAIL,from:{email:env.NOTIFICATION_FROM,name:'Formularios CGV'},subject,text,html});
}

export async function GET(req:Request,{params}:{params:Promise<{id:string}>}){
 const {id}=await params;if(await participantAccess(req)!==id)return noAccess();
 const {data}=await read();const article=(data.articles||[]).find((item:Article)=>item.id===id);if(!article)return noAccess();
 return json({article:{...newArticle(id),...article},version:data.articleVersions?.[id]||0});
}

export async function PUT(req:Request,{params}:{params:Promise<{id:string}>}){
 const {id}=await params;if(!sameOrigin(req)||await participantAccess(req)!==id)return noAccess();
 if(!req.headers.get('content-type')?.includes('application/json'))return json({error:'Se requieren datos en formato JSON.'},415);
 const raw=await req.text();if(raw.length>180000)return json({error:'El artículo es demasiado extenso.'},413);
 let input:{article?:Article;version?:number;submit?:boolean};try{input=JSON.parse(raw);}catch{return json({error:'Revisa la información del artículo.'},400);}
 if(!input.article||!Number.isInteger(input.version)||input.version!<0)return json({error:'Revisa la información del artículo.'},400);
 const article=input.article;for(const field of ['authorName','authorRole','month','title','excerpt','body','imageId','imageAlt','status','submittedAt'] as const)if(!text(article[field]))return json({error:'Revisa los campos del artículo.'},400);
 if(article.id!==id||!/^A\d{3,}$/.test(id)||article.month&&!/^\d{4}-(0[1-9]|1[0-2])$/.test(article.month)||article.imageId&&!/^[a-f0-9-]{36}$/.test(article.imageId))return json({error:'Revisa los datos del artículo.'},400);
 if(input.submit&&(!article.authorName.trim()||!article.title.trim()||!article.excerpt.trim()||article.body.trim().length<200||!article.imageId||!article.imageAlt.trim()))return json({error:'Antes de enviar, completa el autor, mes, título, resumen, artículo, imagen y descripción de la imagen.'},400);
 if(article.imageId){const file=await env.BUCKET!.head(article.imageId);if(!file||file.customMetadata?.personId!==id)return noAccess();}
 for(let attempt=0;attempt<3;attempt++){
  const current=await read();const versions=current.data.articleVersions||{};if((versions[id]||0)!==input.version)return json({error:'El artículo cambió en otra ventana. Recarga antes de guardar.'},409);
  const existing=(current.data.articles||[]).find((item:Article)=>item.id===id);if(!existing)return noAccess();
  const contentChanged=['authorName','authorRole','month','title','excerpt','body','imageId','imageAlt'].some(field=>existing[field as keyof Article]!==article[field as keyof Article]);const previouslySubmitted=existing.status==='Enviado para revisión';
  const now=new Date().toISOString();const saved:Article={...article,status:input.submit?'Enviado para revisión':'Borrador',submittedAt:input.submit?now:(article.submittedAt||'')};
  current.data.articles=[...(current.data.articles||[]).filter((item:Article)=>item.id!==id),saved];current.data.articleVersions={...versions,[id]:input.version!+1};
  const result=await env.DB!.prepare('UPDATE reports SET payload = ?, version = ?, updated_at = ? WHERE id = ? AND version = ?').bind(JSON.stringify(current.data),current.version+1,now,'main',current.version).run();
  if(result.meta.changes){if(input.submit&&(contentChanged||!previouslySubmitted))try{await notifySubmission(id,saved);}catch(error){console.error('Article submission notification failed',error);}return json({article:saved,version:input.version!+1,savedAt:now});}
 }
 return json({error:'No se pudo guardar porque hubo otro cambio. Inténtalo de nuevo.'},409);
}
