/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** 'plain' builds a plain red tin instead of the club-branded one. */
  readonly VITE_TIN?: 'club' | 'plain';
}
