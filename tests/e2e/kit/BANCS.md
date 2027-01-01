## Bancs

Kit de banc, version dans `VERSION` (à côté de ce guide). Les fichiers du kit se copient tels quels dans le module,
dans un dossier à lui (par exemple `tests/e2e/kit/`) ; on ne les modifie pas : un écart se corrige dans la source du
kit, puis le kit est rediffusé. Exclure du lint et du formatage du module ce dossier **et la copie de `repos.mjs`** dans
le module d'essai (« Attente de repos ») : reformatés, ils ne sont plus des copies.

Les essais e2e passent par le **service de bancs** du poste : il tient la file d'attente, lance une instance Foundry
prête (système, modules du manifeste, contenu premium déjà en cache, monde ouvert), la suit et la nettoie. Le module ne
lance jamais Foundry lui-même. Sans service : « banc en jeu non disponible », et rien d'autre (pas de repli).
Une demande déjà en file survit à un redémarrage du service : le client réessaie jusqu'à 2 min et garde son rang.

### Version du système Cosmere

Sans rien demander, l'instance a la version du système du service (celle que l'API du module vise aujourd'hui). Pour en
essayer une autre (avant une migration, par exemple) :

- `FOUNDRY_BANCS_SYSTEME=3.2.0` dans l'environnement du banc ou de la recette : la même suite, sans rien modifier ;
- ou `systeme: '3.2.0'` dans les options de `miseEnPlace`, `recette` ou `reserver` (il l'emporte).

La version est celle d'une publication du système (`3.2.0`, `prerelease-3.2.0`) ; pas une branche ni un clone local. Les
modules officiels sont servis dans une version compatible avec elle quand il y en a une ; sinon ils manquent : les
déclarer dans `modulesFacultatifs` s'ils ne servent qu'à quelques essais. Le premier banc d'une version attend son
contenu (plusieurs minutes, jusqu'à une heure au pire) ; les suivants partent aussi vite que d'habitude. Vérifier la
version en jeu si l'essai en dépend : `game.system.version`. Deux versions se comparent par deux lancements ; une recette
par version se demande avec la même fiche (chacune a son verdict).

### Dépendances servies par l'instance

L'instance a déjà les modules du manifeste du service, dont **Cosmere Advanced Encounters, le fork**
(identifiant `cosmere-advanced-encounters`, titre « Cosmere Advanced Encounters (fork) ») et son socle
**Cosmere Enhanced System** (`cosmere-enhanced-system`). Ne pas les télécharger : les nommer dans `modules`.

- Les deux sont à leur dernière release (ni pré-version), relevée à chaque réservation. Une release qui ne peut pas
  s'activer avec le système de l'instance est remplacée par une version antérieure connue du service. Relevé
  impossible (réseau) : la version gardée est servie.
- La mise en place échoue si un module activé déclare un minimum (`relationships.requires` ou `systems`) que la version
  servie n'atteint pas, en Foundry 13 aussi : « dépendance sous le minimum déclaré : … ».
- **Rafraîchissement du cache en échec** : le banc a le contenu du dernier rafraîchissement réussi, qui peut être bien
  plus ancien que la dernière release ; un module que ce contenu n'a pas est installé à la version de repli du manifeste
  du service, ancienne elle aussi (avec un contenu premium : sans contenu du tout, le banc qui l'exige échoue avec la
  cause). La sortie du banc ne le signale pas, hors la version écrite ci-dessous : le **suivi** (page des bancs,
  `cache.echecs` de `GET /etat`) dit depuis quand, la cause et la date du contenu servi. Le service réessaie au plus
  toutes les 30 min.
- La version servie s'écrit dans la sortie du banc (`[banc] modules actifs : …`) et se lit en jeu :
  `game.modules.get('cosmere-advanced-encounters').version`. La contrôler dans `preparer` si l'essai en exige une.
- Un module activé entraîne ceux qu'il exige (`relationships.requires`) et que l'instance a.
- **Autre chose que ce qui est servi** (l'original `posadist-revolution/cosmere-advanced-encounters`, une pré-version,
  une branche) : le télécharger ou le construire dans un dossier ignoré de git et le donner dans `liens`. Un dossier lié
  remplace le module servi de même identifiant.

### Quand un essai e2e est justifié

Un essai e2e coûte une place (un Foundry et un navigateur, de 0,5 à 2,5 Go selon le banc) et des secondes par geste. Il est justifié
seulement pour le **geste réel** : ce que l'utilisateur fait dans l'interface (clic, glisser, menu, fiche), et ce que
seul un vrai client Foundry montre (rendu, sockets entre MJ et joueur). Le reste :

- logique pure (calculs, règles, transformation de données) : **Vitest** ;
- comportement dans Foundry sans geste (hooks, documents, API du module) : **Quench**, lancé une fois depuis le banc.

### Mise en place

Environnement de l'utilisateur (jamais dans le dépôt) : `FOUNDRY_BANCS_JETON`, seul requis ; l'adresse est
`127.0.0.1:47300` (port de départ du service), sauf `FOUNDRY_BANCS_URL` ou `FOUNDRY_BANCS_PORT`. Dépendance de développement : `@playwright/test`.

`playwright.config` :

```js
import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'tests/e2e',
  globalSetup: './tests/e2e/global-setup.mjs',
  // Un monde par banc : essais en série.
  workers: 1,
  fullyParallel: false,
  timeout: 120_000,
  reporter: [['list'], ['./tests/e2e/kit/reporter.mjs']],
  // Traces gardées seulement pour un essai en échec.
  use: {
    // Un clic bloqué échoue vite, au lieu de tenir la place jusqu'à la limite de l'essai.
    actionTimeout: 15_000,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    // La carte graphique du poste, pour le canevas (voir « Le canevas sur la carte graphique »).
    launchOptions: process.platform === 'win32'
      ? { args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--enable-gpu-rasterization'] }
      : {},
  },
  outputDir: 'test-results',
});
```

**Le canevas sur la carte graphique.** Un Chromium sans écran dessine le canevas de Foundry en logiciel : quelques
images par seconde, une page saturée, des clics et des `evaluate` bien plus lents. Avec les `launchOptions` ci-dessus
(Windows), il passe par la carte : sur un banc qui joue avec le canevas, la durée a été divisée par huit.

`tests/e2e/global-setup.mjs` : réserver, lier le module construit, activer les modules, préparer le monde ; le
teardown rendu libère le banc, même en échec.

```js
import { miseEnPlace } from './kit/mise-en-place.mjs';

export default miseEnPlace({
  module: 'mon-module',
  liens: ['dist', 'tests/e2e/module-essais'],   // module construit, module d'essai
  modules: ['mon-module-essais'],              // à activer en plus (dépendances du manifeste comprises)
  modulesFacultatifs: [],                      // restés inactifs, le banc continue (voir plus bas)
  joueurs: ['Joueur'],
  preparer: async (page) => {
    // Une fois par banc, par l'API (session MJ) : personnages, scène, réglages de départ.
    await page.evaluate(async () => { /* ... */ });
  },
});
```

Avec le canevas (`creerFixtures({ canvas: true })`), Foundry mesure aussi un coût de déplacement, qu'une session sans
canevas ne voit pas : un essai peut changer de résultat en passant de l'un à l'autre.

La session de `preparer`, elle, est **toujours sans canevas** : `canvas.draw` y échoue (« You may not call Canvas#draw
before Canvas#initialize »), alors que le même code passe dans un essai avec canevas. Ce qui demande le canevas se fait
dans l'essai.

Un gestionnaire peut rester en attente pendant `preparer` (le dialogue d'accueil d'un module, par exemple) : le repos ne
vient alors jamais. `oublierAttentes(page)` avant le geste à suivre.

**Le monde que `preparer` trouve.**

- Il s'ouvre **en pause** (Foundry 13 et 14) : un joueur ne peut alors pas déplacer son jeton.
  `await game.togglePause(false, { broadcast: true })`.
- Un joueur **sans personnage attitré** reçoit la fenêtre de configuration de Foundry à sa première entrée : lui en
  attribuer un (`await game.users.getName('Joueur').update({ character: acteur.id })`).
- `preparer` peut finir avant ce qu'un module lance par minuterie après `ready` (Item Piles : 600 ms) : ce travail se
  rejoue alors dans la première session du banc. Attendre un état qui prouve qu'il est fini.

**Dossiers liés : des jonctions, pas des copies.** Ce que Foundry écrit dans un dossier de `liens` s'écrit dans le dépôt.
Dès que le module a un compendium, deux bancs lancés ensemble sur le même `dist/` se gênent (verrous LevelDB), et
Foundry 14 convertit sur place les compendiums d'un module d'avant. Lier alors une copie par lancement. Donner à la
copie un vrai numéro de version : en `0.0.0`, les modules qui exigent une version minimale de celui-ci restent inactifs.

```js
import { cpSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const copie = path.join(mkdtempSync(path.join(tmpdir(), 'banc-')), 'dist');
cpSync('dist', copie, { recursive: true });
// miseEnPlace({ ..., liens: [copie, 'tests/e2e/module-essais'] })
```

**Aller plus vite** (bancs qui comparent des captures ou convertissent beaucoup). Chronométrer d'abord chaque étape,
puis n'agir que sur la plus lente. Pistes relevées par un module, à mesurer chez soi :

- arguments de Chromium `--disable-frame-rate-limit --disable-gpu-vsync` ;
- transitions raccourcies par `page.addStyleTag` : `* { transition-duration: 1ms !important; }` (à reposer après un
  rechargement). Pas `transition: none` : Foundry attend la fin des transitions de ses fenêtres, qui ne vient alors que
  par son délai de secours d'une seconde, et un code qui l'attend sans délai reste bloqué ;
- captures comparées au pixel : `--disable-gpu-rasterization` à la place de `--enable-gpu-rasterization` (ci-dessus). La
  rastérisation sur la carte pour un banc qui **joue** avec le canevas, en logiciel pour un banc qui **compare** des
  images ;
- `Page.captureScreenshot` (session CDP) est plus rapide que `page.screenshot`, mais ne fige pas les animations
  (`animations: 'disabled'` n'a pas d'équivalent).

**Modules facultatifs.** Un module de `module` ou `modules` resté inactif arrête le banc. S'il ne sert qu'à quelques
essais (contenu officiel pas encore compatible avec le système de l'instance, par exemple), le mettre dans
`modulesFacultatifs` **au lieu de** `modules` (laissé dans les deux, il est facultatif) : il est activé s'il peut
l'être ; inactif ou absent, il est annoncé dans la sortie du banc avec la raison et le banc continue.

- Chaque essai qui en dépend commence par `exigerModule` : il échoue alors avec la raison. Jamais de `test.skip` : un
  essai sauté passe pour un banc vert.
- `preparer` ne prépare ce qui en dépend que s'il est actif (`game.modules.get(id)?.active`).

```js
import { exigerModule } from './kit/foundry.mjs';

test('le livre officiel a son bouton', async ({ mj }) => {
  await exigerModule(mj.page, 'mon-livre');
  // ...
});
```

**Contrôler ce qui est vraiment actif, dans `preparer`.**

- Un dossier lié prend la place du module installé de même identifiant dans l'instance (la doublure d'un module payant,
  par exemple). Vérifier en jeu que c'est bien lui, par son titre ou sa version, et échouer sinon.
- La version d'une dépendance dans l'instance n'est pas forcément celle attendue. Si le banc en vise une précise, la
  télécharger **avant** la réservation (somme vérifiée, dans un dossier ignoré de git), la lier, et contrôler sa version.
  La prendre par son adresse de publication (`…/releases/download/<version>/<fichier>`) et la garder d'un banc à
  l'autre : chercher « la dernière » par l'API de GitHub épuise son quota anonyme (60 requêtes par heure), et une release
  toute neuve peut rester un moment sans ses fichiers. Sous Windows, extraire un zip avec
  `%SystemRoot%\System32\tar.exe` : le `tar` de Git Bash ne les lit pas.

```js
preparer: async (page) => {
  const version = await page.evaluate(() => game.modules.get('ma-dependance').version);
  if (version !== '1.2.3') throw new Error(`ma-dependance ${version} active, 1.2.3 attendue`);
},
```

`tests/e2e/fixtures.mjs` :

```js
import { creerFixtures } from './kit/fixtures.mjs';

export const test = creerFixtures({ moduleEssai: 'mon-module-essais' });
export { expect } from '@playwright/test';
export { marquer } from './kit/foundry.mjs';
```

### Cycle de vie d'un banc

- **Lancement** (une fois) : `global-setup` demande une place au service et attend son tour (rang affiché) ; le service
  lance l'instance ; le bail est renouvelé toutes les 15 s tant que le banc tourne ; le navigateur ne s'ouvre qu'une
  fois l'instance prête ; modules activés, joueurs créés, monde préparé. À la fin, même en échec, le teardown libère
  le banc. Un banc tué sans teardown : le bail expire seul après 60 s et le service arrête l'instance.
- **Worker** (une fois) : `mj` puis `joueur` se connectent, chacun dans son contexte de navigateur. Jamais une
  connexion par essai.
- **Une session de plus** (un second joueur, par exemple) : `ouvrirSession(utilisateur)`, fixture de worker. Elle est
  ouverte à la première demande, gardée jusqu'à la fin du worker, et remise à zéro après chaque essai comme `mj` et
  `joueur`. L'utilisateur est à créer par la mise en place (`joueurs: ['Joueur', 'Témoin']`) :

  ```js
  export const test = creerFixtures({ moduleEssai: 'mon-module-essais' }).extend({
    temoin: [async ({ ouvrirSession }, use) => { await use(await ouvrirSession('Témoin')); }, { scope: 'worker' }],
  });
  ```

- **Essai** : utilise `mj.page` et `joueur.page`, marque ce qu'il crée, puis la remise à zéro passe.

### Remise à zéro par l'API

Entre deux essais, le monde revient à l'état laissé par `preparer`, par l'API, sans reconnexion ni rechargement (sauf
si l'essai porte justement sur eux) :

- chaque document créé par un essai porte sa marque : `Actor.create(marquer({ name, type }, marque))` (drapeau
  `flags.world.banc`) ; jetons et objets embarqués aussi. Marquer `prototypeToken` (`prototypeToken: { flags }`) suffit
  pour tous les jetons de l'acteur : un jeton reprend les drapeaux de son prototype ;
- après chaque essai, la fixture automatique, dans **chaque session ouverte**, ferme les fenêtres
  (et attend la fin des rendus et des fermetures en cours), appelle
  `game.modules.get(<module d'essai>).api.remiseAZero()` si le module d'essai l'expose (état propre au module : ce
  qu'il garde hors des documents), rend la scène (avec canevas, voir plus bas) et vide les notifications ; chez le MJ, elle supprime aussi tous les documents
  marqués et ferme tous les combats (`toutSupprimer`, par défaut `['combats']`) ;
- `remiseAZero()` tourne donc aussi dans la page du joueur : l'état en mémoire s'y remet à zéro, les documents et les
  réglages du monde s'y écrivent seulement `if (game.user.isGM)`. Un échec chez le joueur n'arrête pas le banc, il est
  dit une fois dans sa sortie ; chez le MJ, il fait échouer l'essai ;
- les messages de chat créés par le système ne portent pas la marque : si les essais en produisent,
  `toutSupprimer: ['combats', 'messages']` ;
- un monde préparé avec un combat à garder : `toutSupprimer: []`, et le module d'essai remet ce combat au départ ;
- un réglage changé par l'essai passe par `reglages.poser('mon-module.cle', valeur)` : remis à sa valeur d'avant.

```js
import { test, expect, marquer } from './fixtures.mjs';

test('la fiche affiche le bouton', async ({ mj, joueur, marque, reglages }) => {
  await reglages.poser('mon-module.mode', 'complet');
  await mj.page.evaluate(async (donnees) => {
    await Actor.create(donnees);
  }, marquer({ name: 'Héros', type: 'character' }, marque));
  // ... le geste réel, chez le joueur
});
```

Dans un module en TypeScript, `client.d.mts`, `fixtures.d.mts`, `foundry.d.mts`, `mise-en-place.d.mts` et `recette.d.mts`
(même dossier) typent ces fichiers : ni retypage, ni `allowJs`. `creerFixtures` garde les fixtures de Playwright (`browser`,
`page`, `baseURL`…).

`mj.erreurs` et `joueur.erreurs` (console et page) **s'accumulent pendant tout le worker**. Pour contrôler les erreurs à
chaque essai, retenir l'indice déjà contrôlé :

```js
const vues = new Map();   // session -> nombre d'erreurs déjà contrôlées
export function nouvellesErreurs(session) {
  const nouvelles = session.erreurs.slice(vues.get(session) ?? 0);
  vues.set(session, session.erreurs.length);
  return nouvelles;
}
```

Avec le suivi de `repos.mjs` (« Attente de repos »), l'erreur d'une écoute de hook est suivie d'une seconde entrée,
`[banc] origine de l'erreur d'une écoute : …`, avec la pile d'origine : Foundry ne l'affiche pas dans la sienne, et un
contrôle qui cherche l'identifiant du module dans la console ne la verrait pas.

La marque ne sert qu'à la **présence** : la remise à zéro supprime tout document qui en porte une. Quand les documents
sont créés dans des aides qui tournent dans la page, une marque constante suffit ; la marque propre à l'essai
(`marque`) n'est utile que pour distinguer des essais.

**Documents gardés et modifiés par les essais.** La marque ne rend pas son état à un document préparé (un personnage
commun, son jeton) qu'un essai modifie. Le module d'essai en garde un **relevé de départ**, pris à la fin de `preparer`,
et `remiseAZero()` le restaure :

```js
// module d'essai ; le relevé est dans un réglage du monde : il survit à un rechargement
const CHAMPS = ['name', 'system', 'flags', 'ownership'];
const choisir = (donnees) => Object.fromEntries(CHAMPS.map((c) => [c, donnees[c]]));
const pareil = (a, b) => JSON.stringify(a) === JSON.stringify(b);

Hooks.once('init', () => {
  game.settings.register('mon-module-essais', 'depart', { scope: 'world', config: false, type: Object, default: {} });
  game.modules.get('mon-module-essais').api = { relever, remiseAZero };
});

async function relever() {   // appelée à la fin de `preparer`
  await game.settings.set('mon-module-essais', 'depart', { acteurs: game.actors.map((a) => a.toObject()) });
}

async function remiseAZero() {
  if (!game.user.isGM) return;
  for (const depart of game.settings.get('mon-module-essais', 'depart').acteurs ?? []) {
    const acteur = game.actors.get(depart._id);
    if (!acteur) continue;
    const connus = new Set(depart.items.map((i) => i._id));
    const ajoutes = acteur.items.filter((i) => !connus.has(i.id)).map((i) => i.id);
    if (ajoutes.length) await acteur.deleteEmbeddedDocuments('Item', ajoutes);
    // Seulement s'il a changé ; `recursive: false` retire aussi les clés ajoutées.
    if (!pareil(choisir(acteur.toObject()), choisir(depart))) await acteur.update(choisir(depart), { recursive: false });
  }
}
```

De même pour ce que les essais changent d'autre : objets modifiés ou supprimés, effets, jetons (position, disposition),
réglages du module, pause.

**La scène, avec canevas : le kit la rend.** Après chaque essai, après `remiseAZero()`, chaque session avec canevas
retrouve la vue (position et zoom) et les jetons pris qu'elle avait à sa connexion, et le MJ rend à chaque scène sa
vision des jetons (`tokenVision`). Rien à écrire dans le module d'essai. Une scène affichée pour la première fois en
cours d'essai a pour départ ce qu'elle montrait à son `canvasReady`. Sans canevas, aucun effet.

Reste au module d'essai : la vision portée par les jetons (`sight`, des documents : voir ci-dessus), les autres réglages
de la scène, et revenir à la scène de départ si un essai en affiche ou en active une autre.

**Ce qui reste dans les pages.** Elles ne sont pas rechargées : une fonction remplacée (`Math.random`, une méthode
doublée) ou un gestionnaire de hook retiré par un essai le reste pour les suivants. L'état en mémoire des modules tiers reste aussi (un tiroir ouvert, par exemple) : `remiseAZero()` le remet. L'essai
remet ce qu'il a remplacé dans un `finally` (ou une fixture), ou recharge la page (`page.reload()` puis `attendrePret(page)`). `repos.mjs` enveloppe les gestionnaires :
pour en reconnaître un dans `Hooks.events`, la fonction d'origine est sous `Symbol.for('banc.repos.origine')` :

```js
const ORIGINE = Symbol.for('banc.repos.origine');
const inscrit = Hooks.events.updateActor.find(({ fn }) => String(fn[ORIGINE] ?? fn).includes('monGeste'));
```

**Un essai « sans le MJ »** (ou sans un joueur) ne ferme jamais le contexte d'une session de worker : les essais suivants
s'en servent. Envoyer sa page ailleurs, puis la ramener avant la fin de l'essai, même en échec :

```js
await mj.page.goto('about:blank');
try {
  await joueur.page.waitForFunction((nom) => !game.users.getName(nom).active, mj.utilisateur);
  // ... l'essai, chez le joueur
} finally {
  await mj.page.goto('/game');
  await attendrePret(mj.page);
}
```

**Ce que la remise à zéro ne ferme pas.** La boîte d'un éditeur ProseMirror (lien, image, tableau :
`dialog.menu-dialog.prosemirror`) n'est pas une fenêtre de Foundry : restée ouverte, elle intercepte les clics des
essais suivants. La retirer dans `remiseAZero()` du module d'essai :

```js
document.querySelectorAll('dialog.menu-dialog').forEach((boite) => boite.remove());
```

### Liste de modules variable

Changer les modules actifs demande un rechargement, et chaque page garde son ancienne liste tant qu'elle n'est pas
rechargée. Si des essais demandent des listes différentes :

- comparer les modules actifs **de chaque page** à la liste voulue (`game.modules.get(id).active`), et ne recharger que
  celles qui diffèrent (`page.reload()` puis `attendrePret(page)`), sans reconnexion ; celle du joueur aussi, même quand
  l'essai ne s'en sert pas ;
- regrouper les essais de même liste par **projets Playwright** (`projects`, une option de fixture par projet) : la liste
  ne change qu'une fois par projet.

### Jamais d'attente fixe

Pas de `waitForTimeout` ni de `sleep` : une attente fixe est trop courte sur un poste chargé et trop longue le reste
du temps. On attend un **état** : assertion qui réessaie (`expect(...).toBeVisible()`), `page.waitForFunction`,
`expect.poll`.

**Pas de fonction `async` dans `page.waitForFunction`** : la promesse rendue compte pour vraie, l'attente s'arrête au
premier appel, même si elle se résout à `false`. Pour une condition asynchrone, `expect.poll` et `page.evaluate` :

```js
await expect.poll(() => page.evaluate(async () => (await game.packs.get('mon-module.objets').getIndex()).size)).toBe(3);
```

Attendre l'état **final** : pendant une migration, un numéro de format attendu en dur peut passer sur une valeur
intermédiaire. Attendre ce qui marque la fin de la migration, puis contrôler le numéro.

Un banc qui va plus vite découvre des courses. Les cas connus :

- infobulle : Foundry l'active 500 ms après l'entrée du pointeur ; refaire le survol jusqu'à voir le texte. Inactif,
  `#tooltip` garde son dernier texte : attendre un texte qui **change** entre les deux états, ou l'infobulle active
  (`#tooltip.active`), sinon l'essai réussit sur l'ancienne ;
- centrage de la vue : attendre la fin de l'animation (`CanvasAnimation.getAnimation('canvas.animatePan')`). La vue d'un
  joueur se recentre d'elle-même sur son jeton : attendre **juste avant** de calculer le point à cliquer, et recalculer ce
  point à chaque tentative ;
- jeton animé (avec le canevas) : un geste fait avant la fin de son déplacement part d'une position intermédiaire ;
  attendre `token.movementAnimationPromise` ;
- glissé de jeton : venir de hors du jeton, attendre son aperçu, redonner le dernier mouvement (Foundry ignore celui
  qui suit le précédent de trop près) ;
- délai mesuré par `Date.now()` : avancer l'horloge du client plutôt que d'attendre ;
- dialogue : il se ferme en s'animant ; attendre sa disparition avant de rouvrir le même, sinon l'essai répond à
  l'ancien. Une fiche aussi : en train de se fermer, elle compte encore comme visible ;
- fiche rouverte : elle revient sur son dernier onglet. Pour une fiche neuve, `actor._sheet = null` une fois l'ancienne
  fermée (dans `remiseAZero()`, par exemple), ou choisir l'onglet dans l'essai ;
- bouton « prendre son tour » du suivi des combats (système Cosmere) : survolé, il tourne sans fin et n'est plus
  « stable » pour Playwright ; écarter la souris après le clic (`page.mouse.move(0, 0)`) ;
- menu d'en-tête d'une fiche, Foundry 14 : ses entrées (`.context-item`) sont hors de la fiche et sans `data-action` ;
  les viser par leur texte. Un clic pendant que le menu se place peut se perdre : vérifier son effet ;
- « rien ne se passe » : attendre le repos de la page (ci-dessous).

### Gestes et sessions : ce qui surprend

- Flèches du clavier, Foundry 14 : elles déplacent la **vue**, pas le jeton. Le jeton sélectionné se déplace par
  `KeyW`, `KeyA`, `KeyS`, `KeyD` (qui valent aussi en 13).
- Foundry 14, session **sans canevas** : `game.combat` reste vide alors qu'un combat est actif. Lire
  `game.combats.find((c) => c.isActive)`, ou ouvrir la session avec le canevas.
- Foundry 14 : `game.socket.emit('world', …)` répété trop vite répond `{ retryAfter }` (en millisecondes) au lieu des
  données du monde : attendre ce délai et redemander.
- Journal de chat (Foundry 13 et 14) : après des suppressions de messages dans le désordre, une carte peut figurer
  **deux fois** dans `#chat`, et `updateMessage` ne redessine que la première copie. Désigner celle-là (`.first()`).
- Marqueur de tour : `CONFIG.Combat.settings.turnMarker.enabled` s'est trouvé à `false` dans certaines instances (de
  façon intermittente, vu en Foundry 14, cause non cherchée). Un essai qui en dépend l'active lui-même.
- Système Cosmere 3.2.x, boutons des cartes du chat : le réglage client `cosmere-rpg.applyButtonsTo` vaut **des mots**,
  `SelectedOnly` (par défaut), `TargetedOnly`, `SelectedAndTargeted`, `PrioritizeSelected` ou `PrioritizeTargeted`. Un
  nombre (`0` ou `"0"`) n'est pas converti : les boutons ne visent alors personne. Pour revenir au défaut :
  `await game.settings.set('cosmere-rpg', 'applyButtonsTo', 'SelectedOnly')`, dans la session qui clique, puis recharger.
- Système Cosmere, coût d'une action (fenêtre « Consume Resource ») : un coût **fixe** n'a qu'une case et le bouton
  Continue ; le champ numérique n'existe que pour une plage. Attendre la fenêtre, puis ne remplir que le champ présent :

  ```js
  await expect(dialogue.locator('button[data-action="continue"]')).toBeVisible();
  const montant = dialogue.locator('input[type="number"]');
  if (await montant.count()) await montant.fill('2');
  ```

- Infobulle juste après un clic sur un onglet de la barre latérale : l'élément survolé peut recevoir l'infobulle de
  l'onglet. Sortir la souris, attendre qu'aucune infobulle ne soit active, survoler, et recommencer le tout :

  ```js
  await expect(async () => {
    await page.mouse.move(0, 0);
    await expect(page.locator('#tooltip.active')).toHaveCount(0, { timeout: 2_000 });
    await element.hover();
    await expect(page.locator('#tooltip.active')).toContainText('texte attendu', { timeout: 2_000 });
  }).toPass({ timeout: 15_000 });
  ```

- Ce qu'un joueur **ne doit pas lire** (jet secret, nom caché) : lire le journal affiché dans sa page, pas
  `message.visible`, qui ne dit pas ce que la carte montre. Onglet du chat ouvert, et d'abord voir un texte qu'il doit
  lire : sur un journal caché ou pas encore rendu, l'absence passe à tort.

  ```js
  const journal = joueur.page.locator('#chat li.chat-message:visible');
  await expect(journal.filter({ hasText: 'texte public' })).toHaveCount(1);
  expect((await journal.allInnerTexts()).join('\n')).not.toContain('le secret');
  ```

### Captures et étapes sans délai

- Charger les images **avant** de défiler et de mesurer : une image différée (`loading="lazy"`) qui arrive pendant le
  défilement change les hauteurs. `chargerImages(page, '<sélecteur> img')` (de `foundry.mjs`) les charge, les décode et
  rend les adresses des illisibles.
- `page.evaluate` et les commandes CDP (`session.send`) n'ont **aucun délai** : une étape qui ne répond pas tient le banc
  jusqu'à la limite de l'essai, sans dire laquelle. `limiter(etape, promesse, delai)` (30 s par défaut) échoue en la
  nommant :

  ```js
  import { chargerImages, limiter } from './kit/foundry.mjs';

  expect(await limiter('images', chargerImages(page, '#carte img'))).toEqual([]);
  const { data } = await limiter('capture', cdp.send('Page.captureScreenshot'));
  ```

### Attente de repos

`repos.mjs` suit, dans une page, les gestionnaires de `Hooks` (module essayé, système, autres modules) et les demandes au
serveur qui attendent une réponse (`game.socket.emit` : documents, modèles de rendu). La page est au repos quand elle n'a
ni gestionnaire ni demande en attente pendant deux allers-retours de suite avec le serveur. Un travail lancé sans être
rendu (`void travail()` dans un gestionnaire, le clic « utiliser » du système) est donc attendu par ses demandes, et ce
que le serveur avait déjà diffusé à cette page est arrivé. Il se charge dans la page, par le **module d'essai** : Foundry ne sert que
les dossiers liés dans l'instance, on **copie donc `repos.mjs` tel quel dans le dossier du module d'essai** (à
rediffuser avec le kit), et on l'appelle dès son chargement, avant tout `Hooks.on` du module d'essai. Les méthodes
qu'il remplace (`Hooks.on`, `Hooks.off`, `game.socket.emit`) transmettent le `this` de l'appel : appelées détachées,
elles se comportent au banc comme en jeu (`const { on } = Hooks` échoue).


```js
// module d'essai, premier script de module.json « esmodules »
import { suivreHooks } from './repos.mjs';
suivreHooks();
```

Dans un essai :

```js
import { attendreRepos } from './kit/foundry.mjs';

await expect(carte).toBeVisible();          // d'abord voir l'effet du geste
expect(await attendreRepos(mj.page)).toBe(true);
await expect(bouton).toHaveCount(0);        // puis « rien d'autre ne s'est passé »
```

- `attendreRepos(page, { limite })` rend `false` si le repos n'est pas venu dans la limite (10 s par défaut) : un
  gestionnaire qui attend la réponse à un dialogue ne finit qu'une fois le dialogue répondu. Dans une boucle qui répond
  aux dialogues, une limite courte.
- La remise à zéro du kit oublie ce qui reste en attente, dans chaque session : rien à écrire pour cela.
- Une question posée à un autre client (`user.query`) compte comme une demande : pas de repos avant sa réponse.
- **N'est pas suivi** : un hook pas encore appelé (d'où l'effet vu d'abord, quand il y en a un) ; dans un travail non
  rendu, ce qui n'est pas une demande au serveur, soit les minuteries, les animations, les `fetch` et un dialogue laissé
  ouvert (la page est « au repos » pendant qu'il attend sa réponse) ; ce qu'un autre client fait en recevant le
  changement : attendre d'abord la page qui a fait le geste, puis celle qui observe.

**Minuterie du module** (`setTimeout`, `debounce`), que le repos ne suit pas : après le repos, une minuterie un peu plus
longue posée **dans la même page** (elle finit donc après celle du module, même sur un poste chargé), puis un second repos
pour ce que celle du module a lancé :

```js
export async function attendreMinuterie(page, delaiDuModule) {
  expect(await attendreRepos(page)).toBe(true);
  await page.evaluate((ms) => new Promise((r) => setTimeout(r, ms)), delaiDuModule + 50);
  expect(await attendreRepos(page)).toBe(true);
}
```

### Démarrage sans le module d'essai

Le module d'essai change la page : il se charge avec le module essayé, pose le suivi de `repos.mjs`, appelle l'API.
Chez l'utilisateur, rien de cela n'existe, et un banc tout vert ne dit pas que le module démarre seul. **Chaque module
garde un essai qui le démarre sans le module d'essai** : le désactiver, recharger, voir ce que le module fait au
démarrage, ne relever aucune erreur, puis le réactiver, même en échec.

```js
import { test, expect } from './fixtures.mjs';
import { attendrePret } from './kit/foundry.mjs';

test('le module démarre sans le module d\'essai', async ({ mj }) => {
  const activerEssais = async (actif) => {
    await mj.page.evaluate(async (actif) => {
      const configuration = { ...game.settings.get('core', 'moduleConfiguration'), 'mon-module-essais': actif };
      await game.settings.set('core', 'moduleConfiguration', configuration);
    }, actif);
    await mj.page.reload();
    await attendrePret(mj.page);
  };
  const avant = mj.erreurs.length;
  try {
    await activerEssais(false);
    expect(await mj.page.evaluate(() => game.modules.get('mon-module-essais').active)).toBe(false);
    // Un effet visible du démarrage du module (bouton, réglage, API) : « prêt » ne dit pas qu'il a réussi.
    await expect.poll(() => mj.page.evaluate(() => !!game.modules.get('mon-module').api)).toBe(true);
    expect(mj.erreurs.slice(avant)).toEqual([]);
  } finally {
    await activerEssais(true);
  }
});
```

Seule la page rechargée prend la nouvelle liste (« Liste de modules variable ») : les autres sessions gardent le module
d'essai. Un module qui fait quelque chose de propre au joueur au démarrage ajoute le même contrôle chez `joueur`.

### Essais en série dans un monde

Un banc = un monde = `workers: 1`. Un long banc peut se jouer en deux moitiés simultanées
(`--shard=1/2` et `--shard=2/2`), chacune sur sa place et dans son instance. Les essais d'un banc ne dépendent pas de leur
ordre : chacun part de l'état préparé. Mais les deux moitiés partagent le dépôt, il faut donc à chacune :

- **sa copie des dossiers liés** que Foundry écrit ou que le banc reconstruit (`dist/`) : la copie `mkdtempSync` de « Mise
  en place » suffit. Avec un dossier à nom fixe, une moitié efface celui de l'autre (`ENOTEMPTY`, `EPERM`, « modules absents
  de l'instance ») : mettre dans son nom une variable propre à la moitié (`E2E_PART=1`, `E2E_PART=2`) ;
- **son dossier de sortie**, que Playwright vide au départ : `--output test-results/part-1`.

```
E2E_PART=1 npx playwright test --shard=1/2 --output test-results/part-1
E2E_PART=2 npx playwright test --shard=2/2 --output test-results/part-2
```

 Pour aller plus vite, on ne multiplie pas les workers : on retire de l'e2e ce qui n'est pas un geste réel.

### Pendant le travail et avant la PR

- Pendant le travail : un sous-ensemble, `npx playwright test --grep "<motif>"` (quelques essais, quelques minutes).
- Avant la PR : le **banc complet, en arrière-plan** (la session n'attend pas au premier plan : un outil shell
  s'arrête au bout de 10 min) ; on suit son avancement par le service, puis on lit le résultat.
- Le service sert dans l'ordre d'arrivée, 3 places par défaut : un banc peut attendre son tour.

### Suivi par l'API

Pendant qu'il tourne, le banc envoie son avancement (le reporter du kit). Avec le jeton en en-tête
`Authorization: Bearer <jeton>` :

- `GET /suivi/encours` : bancs en cours, essais faits sur le total, échecs ;
- `GET /suivi/<nom>` : un banc (son nom est affiché par la mise en place) ;
- `GET /suivi/termines` : derniers bancs finis, avec leur résultat ;
- `GET /etat` : places, file d'attente, mémoire.

### Recette : faire vérifier un travail par l'humain

Une **recette** est un monde préparé que l'humain ouvre, vérifie et juge, depuis la page de suivi du service. La session
la demande avec une **fiche**, puis attend le verdict.

**Quand en demander une** : le travail est fini (essais verts) et il reste ce que seul un humain peut dire : un rendu,
une ergonomie, un geste agréable ou non, un choix de goût. Pas pour ce qu'un essai vérifie, et pas pour un travail
encore en cours. Le projet peut dire qu'une recette est obligatoire : sa règle l'emporte.

**La fiche** est un fichier JSON, courte : quelques points, chacun **un geste et un résultat attendu**, dits avec ce que
l'humain **voit** (boutons, fenêtres, textes), jamais avec des noms de code.

```json
{
  "titre": "Bouton de repos sur la fiche",
  "issue": "https://github.com/<compte>/<dépôt>/issues/12",
  "pr": "https://github.com/<compte>/<dépôt>/pull/13",
  "version": "a1b2c3d",
  "changements": "La fiche a un bouton « Repos ».",
  "enPlace": "Le personnage « Héros », blessé, ouvert chez le joueur.",
  "points": [
    { "geste": "Chez le joueur, cliquer « Repos » sur la fiche", "attendu": "La santé remonte au maximum" },
    { "geste": "Regarder le chat du MJ", "attendu": "Un message annonce le repos" }
  ]
}
```

`titre`, `issue` (lien `https`) et `points` (1 à 50) sont requis. `comptes` (`{ "nom", "role": "mj" ou "joueur" }`) vaut
par défaut le MJ et les joueurs préparés. Texte seulement, jamais de HTML.

**La commande**, un seul script pour toutes les recettes du module (`tests/e2e/recette.mjs`), avec les mêmes options que
la mise en place (`module`, `liens`, `modules`, `modulesFacultatifs`, `joueurs`, `preparer`) :

```js
import { recette } from './kit/recette.mjs';

await recette(undefined, {
  module: 'mon-module',
  liens: ['dist'],
  preparer: async (page, { fiche }) => {
    // Comme pour un banc, par l'API (session MJ) : le monde dans l'état que la fiche décrit, prêt à vérifier.
    await page.evaluate(async () => { /* ... */ });
  },
});
```

Construire le module d'abord : les dossiers de `liens` sont **copiés** au moment de la demande, la suite du travail ne
change pas la recette.

```
node tests/e2e/recette.mjs <fiche.json>
```

Module en TypeScript : si le script de recette importe des sources du module (un `preparer` commun avec les bancs, par
exemple), le lancer par un outil comme `tsx` (`npx tsx tests/e2e/recette.ts <fiche.json>`).

- **La lancer en arrière-plan** : l'humain répond quand il veut. La session continue autre chose ou finit son tour ;
  elle ne reste pas à attendre au premier plan. Lui dire qu'une recette l'attend, avec son titre.
- **La relancer avec la même fiche** ne crée pas d'autre recette : elle retrouve le verdict, même dans une autre session.
  `--sans-attendre` rend la main tout de suite (verdict s'il est là, sinon code 2).
- Code de sortie : `0` verdict reçu (bon **ou** à revoir : lire la sortie), `2` pas de verdict (pas encore, recette
  supprimée ou périmée), `1` erreur. « banc en jeu non disponible » : pas de repli, le dire.

**Après le verdict**

1. **Recopier mot pour mot** dans l'issue le bloc encadré « à recopier » : ni résumé, ni reformulation.
2. **« À PRÉCISER »** : un problème sans explication. Demander à l'humain ce qu'il a vu, sans deviner, puis ranger sa
   réponse **mot pour mot** sur le point, et la recopier aussi dans l'issue :

   ```
   node tests/e2e/recette.mjs <fiche.json> --preciser 2 - <<'FIN'
   (ses mots)
   FIN
   ```

3. **Remarques** : ce que l'humain a écrit sans en faire un problème, sur un point (même OK) ou sur l'ensemble, sort à
   part. Un problème se corrige ; **une remarque est une idée à lui proposer, jamais une correction faite d'office**. Un
   « Problème » dont le texte dit le contraire (« ça marche très bien ») se demande à l'humain avant de corriger.
4. **À revoir** : corriger, mettre à jour la fiche (`version` au moins ; au besoin les points), puis relancer la commande :
   la nouvelle recette remplace l'ancienne (même module, même issue). Pour redemander sans rien changer à la fiche :
   `--nouvelle`.

### Échecs

- Traces Playwright conservées pour chaque essai en échec (`trace: 'retain-on-failure'`) dans `test-results/` :
  `npx playwright show-trace test-results/<essai>/trace.zip`.
- « Foundry s'est arrêté au démarrage » ou `ECONNREFUSED` à la réservation, une fois : relancer le banc (deux lancements
  simultanés peuvent se disputer un port). S'il revient, c'est un vrai échec.
- Une commande de banc suivie d'un tube (`npm run e2e | tail`) rend le code de sortie de `tail` : un banc en échec passe
  pour vert. `set -o pipefail`, ou rediriger vers un fichier.
- « banc en jeu non disponible » : variables absentes, jeton refusé ou service arrêté ; rien à corriger dans le
  module.
- « lancement du banc … en échec » : l'erreur du lanceur, sans chemin du poste (`<instances>` : le dossier des instances de
  test). Le détail complet est dans le journal du service.
- « dépendance sous le minimum déclaré » : le message dit le minimum exigé et la version servie.
- « modules toujours inactifs » : le message dit la version ou la dépendance exigée ; sinon, compatibilité avec Foundry.
  Si quelques essais seulement en dépendent : `modulesFacultatifs` (« Mise en place »).
