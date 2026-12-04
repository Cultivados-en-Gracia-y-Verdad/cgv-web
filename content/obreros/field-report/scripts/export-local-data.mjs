import {exportSnapshot,privateDir} from './local-data-lib.mjs';
const {data,manifest}=await exportSnapshot();
console.log(`CSV privados actualizados en ${privateDir}`);
console.log(`${data.people.length} Mensajeros, ${data.annual.length} registros anuales, ${data.photos.length} fotos, ${(data.articles||[]).length} artículos y ${Object.keys(data.publishedArticles||{}).length} artículos publicados.`);
console.log(`Copia creada: ${manifest.exportedAt}. Esta carpeta está excluida de Git.`);
