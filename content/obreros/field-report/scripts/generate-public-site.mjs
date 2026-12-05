import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import { imagesDir, readSnapshot, websiteRoot } from './local-data-lib.mjs';

const { data, manifest } = await readSnapshot();
const contentRoot = path.join(websiteRoot, 'content', 'mensajeros');
const imageRoot = path.join(websiteRoot, 'static', 'img', 'mensajeros');
const articleContentRoot = path.join(websiteRoot, 'content', 'articulos');
const articleImageRoot = path.join(websiteRoot, 'static', 'img', 'articulos');
const marker = '.generated-by-field-report';

async function resetGenerated(directory) {
  try {
    await fs.access(directory);
    try {
      await fs.access(path.join(directory, marker));
    } catch {
      throw new Error(`No se reemplazó ${directory} porque no contiene la marca de contenido generado.`);
    }
    await fs.rm(directory, { recursive: true });
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  await fs.mkdir(directory, { recursive: true });
  await fs.writeFile(
    path.join(directory, marker),
    'Este directorio se genera con npm run site:prepare.\n',
  );
}

function requireImageInfo(imageId, profileId, kind = 'imagen aprobada') {
  const info = manifest.imageFiles?.[imageId];
  if (!info) {
    throw new Error(
      `Falta la ${kind} ${imageId} de ${profileId}. Ejecuta npm run data:export.`,
    );
  }
  return info;
}

const escapeArticleHtml = (value) => String(value || '')
  .replaceAll('&', '&amp;')
  .replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;')
  .replaceAll('"', '&quot;');

function formatArticleBody(value) {
  const lines = String(value || '').replace(/\r\n?/g, '\n').split('\n');
  const output = [];
  const isHeading = (line) => {
    const words = line.trim().split(/\s+/).filter(Boolean);
    return line.length <= 100
      && words.length <= 16
      && !/^[“"'—-]/.test(line)
      && !/[.!,:;”]$/.test(line)
      && !line.includes('\t')
      && !line.includes('→');
  };

  for (let index = 0; index < lines.length;) {
    const line = lines[index].trim();
    if (!line) { index += 1; continue; }

    if (line.startsWith('“')) {
      const quote = [line];
      index += 1;
      while (index < lines.length) {
        const next = lines[index].trim();
        if (!next || /^—\s*/.test(next)) break;
        quote.push(next);
        index += 1;
      }
      const citation = index < lines.length && /^—\s*/.test(lines[index].trim())
        ? lines[index++].trim()
        : '';
      output.push(`<blockquote class="scripture-quotation"><p>${quote.map(escapeArticleHtml).join('<br>')}</p>${citation ? `<cite>${escapeArticleHtml(citation)}</cite>` : ''}</blockquote>`);
      continue;
    }

    if (line.includes('\t')) {
      const rows = [];
      while (index < lines.length && lines[index].trim().includes('\t')) {
        rows.push(lines[index].trim().split('\t').map(escapeArticleHtml));
        index += 1;
      }
      const [head, ...body] = rows;
      output.push(`<div class="article-table-wrap"><table class="article-comparison"><thead><tr>${head.map(cell => `<th>${cell}</th>`).join('')}</tr></thead><tbody>${body.map(row => `<tr>${row.map(cell => `<td>${cell}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`);
      continue;
    }

    if (/^-\s+/.test(line)) {
      const items = [];
      while (index < lines.length && /^-\s+/.test(lines[index].trim())) {
        items.push(lines[index].trim().replace(/^-\s+/, ''));
        index += 1;
      }
      output.push(items.map(item => `- ${escapeArticleHtml(item)}`).join('\n'));
      continue;
    }

    if (isHeading(line)) output.push(`## ${escapeArticleHtml(line)}`);
    else if (line.includes('→')) output.push(`<p class="article-sequence">${escapeArticleHtml(line)}</p>`);
    else output.push(escapeArticleHtml(line));
    index += 1;
  }

  return `${output.join('\n\n')}\n`;
}

const completeIds = new Set(
  data.people
    .filter(
      (person) =>
        person.informationStatus === 'Completo' &&
        person.photoStatus === 'Completo' &&
        person.reportStatus === 'Completo',
    )
    .map((person) => person.id),
);

const profiles = Object.entries(data.publishedProfiles || {})
  .filter(([id, profile]) => profile.verified === true && completeIds.has(id))
  .map(([, profile]) => profile);

// Validate every approved local image before replacing the last good public output.
const requiredSources = new Map();
for (const profile of profiles) {
  for (const photo of profile.photos) {
    if (!photo.imageId) continue;
    const info = requireImageInfo(photo.imageId, profile.id);
    requiredSources.set(
      path.join(imagesDir, info.filename),
      `${profile.id}: ${info.filename}`,
    );
  }
  if (profile.fundingImageId) {
    const info = requireImageInfo(profile.fundingImageId, profile.id, 'imagen QR aprobada');
    requiredSources.set(
      path.join(imagesDir, info.filename),
      `${profile.id}: ${info.filename}`,
    );
  }
}
const articles=Object.values(data.publishedArticles||{}).filter(article=>article.publishedAt);
for(const article of articles){if(article.imageId){const info=requireImageInfo(article.imageId,article.id,'imagen del artículo');requiredSources.set(path.join(imagesDir,info.filename),`${article.id}: ${info.filename}`);}}

const missingSources = [];
for (const [sourcePath, label] of requiredSources) {
  try {
    await fs.access(sourcePath);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    missingSources.push(label);
  }
}

if (missingSources.length > 0) {
  throw new Error(
    `No se reemplazó el sitio público porque faltan imágenes exportadas:\n- ${missingSources.join(
      '\n- ',
    )}\nEjecuta npm run data:export y vuelve a ejecutar npm run site:prepare.`,
  );
}

await resetGenerated(contentRoot);
await resetGenerated(imageRoot);
await resetGenerated(articleContentRoot);
await resetGenerated(articleImageRoot);
await fs.writeFile(
  path.join(contentRoot, '_index.md'),
  '---\ntitle: "Mensajeros CGV"\ntype: "mensajeros"\ndescription: "Conoce a los graduados de CGV que sirven a tiempo completo, sus ministerios y las formas de apoyarlos."\nbanner: "img/group4.jpeg"\nbanner_alt: "Mensajeros y estudiantes de CGV"\n---\n',
);

for (const profile of profiles) {
  const profileDir = path.join(contentRoot, profile.id);
  const publicImageDir = path.join(imageRoot, profile.id.toLowerCase());
  await fs.mkdir(profileDir, { recursive: true });
  await fs.mkdir(publicImageDir, { recursive: true });

  const photos = [];
  for (const photo of profile.photos) {
    let src = photo.externalUrl;
    if (photo.imageId) {
      const info = requireImageInfo(photo.imageId, profile.id);
      await fs.copyFile(
        path.join(imagesDir, info.filename),
        path.join(publicImageDir, info.filename),
      );
      src = `/img/mensajeros/${profile.id.toLowerCase()}/${info.filename}`;
    }
    photos.push({
      id: photo.id,
      src,
      caption: photo.caption,
      location: photo.location,
      credit: photo.credit,
    });
  }

  const heroPhoto = photos.find((photo) => photo.id === profile.heroPhotoId) || photos[0];
  const galleryPhotos = photos.filter((photo) => photo.id !== heroPhoto?.id);
  const heroRecord = profile.photos.find((photo) => photo.id === profile.heroPhotoId) || profile.photos[0];
  let socialImage = heroPhoto?.src || '';
  if (heroRecord?.imageId) {
    const info = requireImageInfo(heroRecord.imageId, profile.id);
    const socialFilename = 'perfil-compartir.jpg';
    await sharp(path.join(imagesDir, info.filename))
      .rotate()
      .resize(1200, 630, { fit: 'cover', position: 'attention' })
      .jpeg({ quality: 76, mozjpeg: true })
      .toFile(path.join(publicImageDir, socialFilename));
    socialImage = `/img/mensajeros/${profile.id.toLowerCase()}/${socialFilename}`;
  }
  let fundingImage = '';
  if (profile.fundingImageId) {
    const info = requireImageInfo(profile.fundingImageId, profile.id, 'imagen QR aprobada');
    await fs.copyFile(
      path.join(imagesDir, info.filename),
      path.join(publicImageDir, info.filename),
    );
    fundingImage = `/img/mensajeros/${profile.id.toLowerCase()}/${info.filename}`;
  }

  const frontMatter = {
    title: profile.name,
    type: 'mensajeros',
    layout: 'single',
    outputs: ['HTML', 'RSS'],
    url: `/mensajeros/${profile.id}/`,
    mensajeroId: profile.id,
    role: profile.role,
    location: profile.location,
    city: profile.city || '',
    country: profile.country || '',
    commendingChurch: profile.commendingChurch || '',
    commendingChurchUrl: profile.commendingChurchUrl || '',
    bio: profile.bio,
    summary: profile.summary,
    description: profile.summary || profile.bio,
    prayerRequests: (profile.prayerRequests || '').split(/\r?\n/).map((request) => request.trim().replace(/^[-*•]\s*/, '')).filter(Boolean),
    fundingLabel: profile.fundingLabel,
    fundingUrl: profile.fundingUrl,
    fundingImage,
    heroImage: heroPhoto?.src || '',
    socialImage,
    banner: socialImage.startsWith('/') ? socialImage.slice(1) : '',
    banner_alt: `Foto principal de ${profile.name}`,
    photos: galleryPhotos,
    publishedAt: profile.publishedAt,
    date: profile.publishedAt,
    lastmod: profile.publishedAt,
  };
  await fs.writeFile(
    path.join(profileDir, 'index.md'),
    `${JSON.stringify(frontMatter, null, 2)}\n`,
  );
}

await fs.writeFile(path.join(articleContentRoot,'_index.md'),'---\ntitle: "Artículo del mes"\ntype: "articulos"\ndescription: "Reflexiones mensuales de Mensajeros y autores invitados de CGV."\n---\n');
for(const article of articles){const slug=(article.month+'-'+article.id.toLowerCase()).replace(/[^a-z0-9-]/g,'-'),articleDir=path.join(articleContentRoot,slug),publicImageDir=path.join(articleImageRoot,article.id.toLowerCase());await fs.mkdir(articleDir,{recursive:true});await fs.mkdir(publicImageDir,{recursive:true});let heroImage='';if(article.imageId){const info=requireImageInfo(article.imageId,article.id,'imagen del artículo');await fs.copyFile(path.join(imagesDir,info.filename),path.join(publicImageDir,info.filename));heroImage=`/img/articulos/${article.id.toLowerCase()}/${info.filename}`;}const frontMatter={title:article.title,type:'articulos',layout:'single',outputs:['HTML','RSS'],url:`/articulos/${slug}/`,articleId:article.id,authorName:article.authorName,authorRole:article.authorRole,month:article.month,description:article.excerpt,excerpt:article.excerpt,heroImage,heroImageAlt:article.imageAlt,publishedAt:article.publishedAt,date:`${article.month}-01T12:00:00-04:00`};await fs.writeFile(path.join(articleDir,'index.md'),`${JSON.stringify(frontMatter,null,2)}\n\n${formatArticleBody(article.body)}`);}

console.log(`${profiles.length} perfiles públicos preparados en content/mensajeros/.`);
console.log(`${articles.length} artículos públicos preparados en content/articulos/.`);
console.log(
  'Solo se generaron datos aprobados. Revisa los cambios y luego usa Git para publicar el sitio.',
);
