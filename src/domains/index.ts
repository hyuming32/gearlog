import type { DomainTemplate } from './templateTypes';
import camping from './templates/camping.json';
import photo from './templates/photo.json';
import music from './templates/music.json';
import market3d from './templates/market3d.json';
import grocery from './templates/grocery.json';
import wishlist from './templates/wishlist.json';

/**
 * 內建領域範本包。要新增範本，只要在 src/domains/templates/ 放一個 JSON 並加進下面陣列。
 * 範本只在建立領域時使用一次，建立後的領域是使用者自己的資料。
 */
export const builtinTemplates: DomainTemplate[] = [
  camping as DomainTemplate,
  photo as DomainTemplate,
  music as DomainTemplate,
  market3d as DomainTemplate,
  grocery as DomainTemplate,
  wishlist as DomainTemplate,
];

export const groceryTemplate = grocery as DomainTemplate;
export const wishlistTemplate = wishlist as DomainTemplate;

export const ALL_DOMAINS = 'all' as const;
export type DomainFilter = string | typeof ALL_DOMAINS;
