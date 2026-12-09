/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_BUILD_RELEASE?: string;
  readonly VITE_BUILD_COMMIT?: string;
  readonly VITE_BUILD_DATE?: string;
  /** The product website ("More about <product>"); default PRODUCT.website (packages/shared/src/product.ts). */
  readonly VITE_INFO_URL?: string;
}

/** The installed plugins' web entries (vite.config.ts, apensumPlugins). */
declare module 'virtual:apensum-plugins' {
  import type { WebPlugin } from './plugin';
  import type { PermissionObject } from '@apensum/shared/permissions';
  const plugins: WebPlugin[];
  export default plugins;
  /** Permission objects from the plugins' manifests (`apensum.permissions`). */
  export const permissions: PermissionObject[];
  /** Each plugin's id, whether it keeps names outside its namespace (`apensum.legacyNames`), its module (`apensum.module.id`). */
  export const manifests: { id: string; legacyNames: boolean; module: string | null }[];
}
