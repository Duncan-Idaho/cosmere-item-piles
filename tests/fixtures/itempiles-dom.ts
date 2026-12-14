// Fragments HTML tels qu'Item Piles 3.3.4 les rend (fenêtre de confirmation, ligne de marchand, carte
// de chat). Le contrat (`tests/contract/`) rend les vrais gabarits d'Item Piles et vérifie que le
// module y trouve ce qu'il cherche ; ces fragments servent aux cas que les tests unitaires varient.

const coin = (text: string, imageFirst: boolean) => {
  const image = `<div class="item-piles-img-container"><img class="item-piles-img" src="x.webp"></div>`;
  const label = `<span>${text}</span>`;
  return `<div style="display:flex; align-items: center;">${imageFirst ? image + label : label + image}</div>`;
};

/** La fenêtre de confirmation d'un achat : listes « payé », « reçu » et « monnaie » d'Item Piles. */
export function tradeDialog({ price = '150 × Item Piles', total = '' } = {}): string {
  return `
  <div id="trade-dialog">
    <section class="window-content">
      <div>
        <div style="display: grid; grid-template-columns: 1fr 0.75fr; margin-bottom: 0.5rem;">
          <div style="display:flex; align-items: center; grid-row: 1;"><span>Objet</span></div>
          <div style="display:flex; justify-content:flex-end; align-items: center; text-align: right;">
            <input type="number">
          </div>
          <div style="margin-top: 0.25rem; display: flex; align-items: flex-start;">
            <div class="price-container"><small>${price}</small></div>
          </div>
          <div style="margin-right: 0.25rem; text-align: right;"><small>${total}</small></div>
        </div>
        <div class="item-piles-bottom-divider" style="display: grid; grid-template-columns: auto auto;">
          <strong class="item-piles-bottom-divider">Vous payez :</strong>
          <strong class="item-piles-bottom-divider item-piles-text-right">Vous recevez :</strong>
          <div>${coin('Pièces d’Item Piles', true)}</div>
          <div style="display:flex; flex-direction: column; align-items: flex-end;">
            ${coin('Objet reçu', false)}
            <span class="item-piles-small-text item-piles-text-right">Monnaie :</span>
            ${coin('Monnaie d’Item Piles', false)}
          </div>
        </div>
        <footer class="sheet-footer item-piles-flexrow"><button type="button">Acheter</button></footer>
      </div>
    </section>
  </div>`;
}

/** Une ligne de la fenêtre d'un marchand (`MerchantItemEntry` et `PriceSelector`). */
export function merchantWindow(price = '3 × Item Piles', multiple = false): string {
  const label = `<small>${price}</small>`;
  return `
  <div id="item-pile-merchant-m1-abc">
    <div class="item-piles-flexrow item-piles-item-row">
      <div>
        <div class="price-container">
          ${multiple ? `<div class="multiple-prices">${label}</div>` : label}
        </div>
      </div>
    </div>
  </div>`;
}

/** La carte de chat d'un achat (`templates/chat/merchant-traded.html`). */
export function chatCard(items: number, contained = 0): string {
  const line = (price: boolean) => `
    <li><img src="x.webp"><label>Objet <small>(x1)</small></label>
    ${price ? '<label class="item-piles-chat-price">Prix d’Item Piles</label>' : ''}</li>`;
  return `<div class="item-piles-chat-card"><ul>
    ${Array.from({ length: items }, () => line(true)).join('')}
    ${Array.from({ length: contained }, () => line(false)).join('')}
  </ul></div>`;
}
