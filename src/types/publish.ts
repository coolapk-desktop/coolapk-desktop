export interface PublishTarget {
  type: 'tag' | 'phone' | 'apk' | 'product_phone';
  id: string;
  title: string;
  logo?: string;
  subTabs?: { pageName: string; title: string; isSubtab?: number; subTabRule?: { min?: string; max?: string; antutuScore?: { min?: string; max?: string }; geekBenchSingleScore?: { min?: string; max?: string }; geekBenchMultiScore?: { min?: string; max?: string }; threeDMarkScore?: { min?: string; max?: string } } }[];
  configRows?: unknown[];
  isOwner?: number;
}

export type PublishMode = 'feed' | 'article' | 'question' | 'vote' | 'secondHand';

export interface TopicPublishContext {
  mode: Extract<PublishMode, 'feed' | 'article'>;
  target: PublishTarget;
}

export interface PublishVote {
  title: string;
  options: string[];
  type: 0 | 1;
  maxChoices: number;
  duration: number;
  showAuthor: boolean;
}

export interface PublishSecondHand {
  title: string;
  categoryId: string;
  price: string;
  priceType: 0 | 1 | 2 | 3;
  dealType: 0 | 1 | 2;
  storeType: 1 | 2;
  link: string;
  city: string;
  province: string;
  country: string;
  cityCode: string;
  latitude?: number;
  longitude?: number;
  product?: PublishSecondHandProduct;
}

export interface PublishSecondHandProduct {
  id: string;
  title: string;
  config?: PublishSecondHandConfig;
}

export interface PublishSecondHandConfig {
  id: string;
  title: string;
  ram: string;
  rom: string;
}

// 仅传递已明确设置的发布选项，重新编辑时由服务端读取原始值。
export interface PublishOptions {
  includeDeviceModel?: boolean;
  targetType?: PublishTarget['type'] | '';
  targetId?: string;
  subTypeId?: string;
  subData?: string;
  visibleStatus?: 1 | -1;
  largeCover?: boolean;
  htmlArticle?: boolean;
  messageTitle?: string;
  questionTitle?: string;
  vote?: PublishVote;
  secondHand?: PublishSecondHand;
  messageCover?: string;
  originalType?: 0 | 1 | 2 | 3;
  extraUrl?: string;
  dyhId?: string;
  mediaUrl?: string;
  mediaInfo?: string;
}
