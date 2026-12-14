import { api } from './shared.js';

const topics = [
  [/fotos[ií]ntesis|cloroplast|tilacoid/i, 'chloroplast plant microscopy'],
  [/mitocondri|ribosom|citoesquelet|golgi|lisosom|membrana plasm[aá]tica/i, 'eukaryotic cell electron microscope'],
  [/meiosi|mitosi|cromosom|crom[aá]tid|gen[oó]ti|transcripci|traducci[oó]n|adn/i, 'chromosomes cell microscopy'],
  [/mutuali|poliniz|n[eé]ctar|abeja/i, 'bee flower pollination'],
  [/ecolog|depred|biomagnific|red acu[aá]tica|cadena alimentaria/i, 'forest ecosystem wildlife'],
  [/alv[eé]ol|diafrag|respiraci[oó]n|pulm[oó]/i, 'lung respiratory system anatomy'],
  [/sangre|plaqueta|hemoglob|eritroc/i, 'human blood cells microscopy'],
  [/nefrona|glom[eé]rul|renal/i, 'kidney nephron anatomy'],
  [/volc[aá]n|cr[aá]ter.*costa rica/i, 'Costa Rica volcano'],
  [/diqu[ií]s|finca 6|esferas precolombinas/i, 'stone spheres Diquis'],
  [/tortuguero/i, 'Tortuguero National Park'],
  [/apolo|armstrong|vostok|gagarin/i, 'spaceflight Apollo 11 spacecraft'],
  [/j[uú]piter|saturno|uran[oó]|neptuno|venus|mercurio|marte|plut[oó]n|ceres/i, 'NASA Solar System planets'],
  [/eclipse|tr[aá]nsito|paralaje|espectro|telescopi/i, 'astronomy observatory telescope'],
  [/galaxia|nebulosa|estelar|supernova|estrella|agujero negro/i, 'NASA nebula galaxy'],
  [/refra[cx]|reflexi|[oó]ptic|polariz|difrac|lente/i, 'light optics prism'],
  [/corriente|volt[aá]|conexi[oó]n en serie|amper|ohm|resistor|bobina/i, 'electric circuit laboratory'],
  [/calor|convecci|termodin[aá]m|energ[ií]a t[eé]rmica/i, 'thermal imaging heat physics'],
  [/fuerza|velocidad|aceleraci|inercia|movimiento/i, 'motion physics demonstration'],
  [/oxidaci|reducci[oó]n|redox|corrosi/i, 'iron rust chemistry'],
  [/enlace|electronegativ|dipolo|polaridad mol/i, 'molecule ball and stick chemistry'],
  [/prot[oó]n|electr[oó]n|neutr[oó]n|is[oó]top|s[ií]mbolo qu[ií]mico|elemento/i, 'periodic table chemistry laboratory'],
  [/neutraliz|amortiguad|indicador|\bpH\b|acidez/i, 'chemistry pH indicator experiment'],
  [/filtraci|destilaci|cromatog|disoluci/i, 'chemistry separation laboratory apparatus'],
  [/geometr|tri[aá]ngulo|circunferencia|tangente|cateto/i, 'geometry diagram triangle circle'],
  [/probabilidad|varianza|mediana|estad[ií]stic/i, 'statistics probability visualization'],
  [/gpu|placa madre|procesador|memoria cach|disco duro/i, 'computer hardware motherboard'],
  [/internet|ethernet|direcci[oó]n ip|\bdns\b|\btcp\b|\bhttp\b/i, 'computer networking ethernet'],
  [/nintendo|zelda|mario|kirby|metroid|pikmin|splatoon|pok[eé]mon/i, 'Nintendo video game console'],
  [/grand theft auto|red dead redemption|rockstar|vice city|liberty city/i, 'Rockstar Games Grand Theft Auto'],
  [/uncharted|tsushima|horizon zero dawn|returnal|god of war|last of us|astro bot|spider.man/i, 'Sony PlayStation video game console'],
  [/minecraft|creeper|nether/i, 'Minecraft building blocks game'],
  [/portal 2|half.life|glados|chell|aperture/i, 'Valve video games Portal'],
  [/museo|pintor|pintura|vermeer|picasso|monet|arte/i, 'art museum paintings gallery'],
  [/compositor|orquesta|ballet|mozart|beethoven|vivaldi/i, 'classical music instruments orchestra'],
  [/novela|cervantes|escritor|borges|literatura/i, 'classic literature books']
];
const defaults = {
  Astronomía: 'NASA astronomical observation', Biología: 'biology natural history microscopy',
  'Cultura general': 'history museum exhibits', Física: 'physics laboratory experiment',
  Geografía: 'world landscape satellite map', Matemáticas: 'mathematics shapes graphs',
  Presidentes: 'presidential government building', Química: 'chemistry laboratory glassware',
  Tecnología: 'computer technology circuits', Videojuegos: 'video game console controller'
};
const conceptQueries = {
  'célula': 'cell microscopy histology', 'genética y división celular': 'chromosomes mitosis microscopy',
  ecología: 'forest ecosystem wildlife', 'fisiología humana': 'human anatomy organ systems',
  'estructura atómica': 'atomic structure model chemistry', 'enlaces e interacciones': 'molecule model ball stick',
  'mezclas y reacciones': 'chemistry experiment laboratory glassware', 'ácidos, bases y equilibrio': 'chemical lab pH indicators',
  'movimiento y fuerzas': 'physics motion experiment', 'ondas y óptica': 'optics laboratory light',
  'electricidad y magnetismo': 'physics circuit coils', 'calor y energía': 'thermal energy infrared photography',
  'cuerpos del sistema solar': 'NASA solar system planets', 'estrellas y galaxias': 'NASA star forming nebula',
  'observación del cielo': 'astronomical observatory night telescope', 'órbitas y exploración': 'NASA satellite space exploration',
  hardware: 'computer hardware circuit board', 'redes e internet': 'ethernet network equipment',
  programación: 'computer programming workstation', 'archivos y datos': 'computer data storage technology',
  geometría: 'geometric construction compass geometry', 'álgebra y funciones': 'math function plot graph',
  'estadística y probabilidad': 'probability statistics dice', 'lógica y conjuntos': 'mathematical sets Venn diagram',
  'obras y autores': 'classic literature book library', 'arte y música': 'art gallery classical instruments',
  'historia e inventos': 'historic inventions science museum', 'Costa Rica': 'Costa Rica mountains culture'
};
const cache = new Map();

export function displayPhoto(url) {
  const media = new URL(url);
  if (/^(?:thumb|upload)\.wikimedia\.org$/.test(media.hostname) && media.pathname.startsWith('/wikipedia/commons/thumb/')) {
    return `/api/gateway?${new URLSearchParams({ endpoint: 'thumbnail', file: media.pathname })}`;
  }
  return url;
}

export function googleImages(question) {
  const url = new URL('https://www.google.com/search');
  url.search = new URLSearchParams({ q: `${question.text} ${question.category}`, udm: '2' });
  return url.href;
}

export function questionImageQueries(question) {
  const text = question.text;
  const country = question.category === 'Geografía' && text.match(/capital de (.+?)[?».]/i)?.[1];
  const presidency = question.category === 'Presidentes' && text.match(/(?:de|en) (Costa Rica|Estados Unidos)/i)?.[1];
  const fallback = defaults[question.category] ?? 'history museum knowledge';
  const matched = topics.find(([pattern]) => pattern.test(text))?.[1];
  const named = text.match(/(?:«([^»]{4,55})»|\b(?:juego|novela|pel[ií]cula|saga)\s+([A-ZÁÉÍÓÚ][\p{L}\d][\p{L}\d :’'.-]{2,42}))/u);
  const subject = (named?.[1] ?? named?.[2] ?? '').trim().split(' ').slice(0, 6).join(' ');
  const query = country ? `${country} geographic landscape` :
    presidency ? `${presidency} presidential building` :
    matched ?? conceptQueries[question.topic] ?? (subject ? `${subject} ${question.category}` : fallback);
  return [...new Set([query, fallback])];
}

export async function questionPhotos(question) {
  for (const query of questionImageQueries(question)) {
    if (!cache.has(query)) cache.set(query, api('images', { params: { q: query } }).then(result => result.photos).catch(() => []));
    const photos = await cache.get(query);
    if (photos.length) return photos;
    cache.delete(query);
  }
  return [];
}
