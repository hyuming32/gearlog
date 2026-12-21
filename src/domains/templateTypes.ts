import type { DomainKind, FieldDef, FieldValue, PackOptionJSON, PackSpec } from '@/db/types';

/**
 * 範本包：App 內建的 JSON 檔（src/domains/templates/*.json），
 * 也可以由使用者把自己的領域「匯出成範本」分享給別人，再「匯入範本」。
 * 範本只在建立領域時用一次，建立後的領域是使用者自己的資料。
 */
export interface DomainTemplate {
  /** 範本格式版本，目前為 1 */
  format: 1;
  id: string; // 'camping' | 'photo' | 'music' | 'market3d' ...
  name: string;
  icon: string;
  color: string;
  description: string;
  /** 領域類型，預設 gear。shopping / wishlist 類範本安裝時，suggestedItems 直接建立成物品 */
  kind?: DomainKind;
  categories: string[];
  /** key 只寫領域內的部分（如 'mount'），安裝時會加上「領域 id.」前綴 */
  fields: FieldDef[];
  suggestedItems: TemplateItem[];
  loadouts: TemplateLoadout[];
}

export interface TemplateItem {
  /** 範本內唯一的代號，給 loadouts 引用 */
  key: string;
  name: string;
  category: string; // 必須在 categories 內
  qty?: number;
  weightG?: number;
  /** @deprecated 舊版單一購買包裝規格，建議改用 packs */
  pack?: PackSpec;
  /** 購買包裝選項（食材用） */
  packs?: PackOptionJSON[];
  fields?: Record<string, FieldValue>;
}

export interface TemplateLoadout {
  name: string;
  items: { key: string; qty?: number }[];
}

/** 安裝時使用者在預覽畫面勾選的結果 */
export interface InstallSelection {
  name?: string; // 可改領域名稱
  icon?: string;
  categories: string[];
  fieldKeys: string[];
  itemKeys: string[];
  loadoutNames: string[];
}
