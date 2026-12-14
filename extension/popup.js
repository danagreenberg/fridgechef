chrome.storage.local.get(['pending', 'results'], function (d) {
  var el = document.getElementById('status');
  if (d.pending && d.pending.items && d.pending.items.length) {
    el.textContent = d.pending.items.length + ' מוצרים מחכים למילוי העגלה. פתחי את אתר הרשת — הפאנל של FridgeChef יופיע בפינה.';
  } else if (d.results) {
    el.textContent = 'בפעם האחרונה נוספו ' + d.results.added + ' מוצרים לעגלה.';
  } else {
    el.textContent = 'אין רשימה ממתינה. ב־FridgeChef: סל ← "מילוי העגלה באתר הרשת".';
  }
});
