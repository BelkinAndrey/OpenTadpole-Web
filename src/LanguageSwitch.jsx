import React, { useLayoutEffect, useSyncExternalStore } from 'react'
import { language, subscribe, setLanguage, t } from './i18n.js'

export function useLanguage(title) {
  const locale = useSyncExternalStore(subscribe,language)
  useLayoutEffect(()=>{
    document.documentElement.lang = locale
    document.title = 'OpenTadpole · '+t(title)
  },[locale,title])
  return locale
}

export default function LanguageSwitch() {
  return <div className="language-switch" role="group" aria-label={t('Язык интерфейса')}>
    {['en','ru'].map(code=><button type="button" key={code} lang={code}
      aria-pressed={language()===code} onClick={()=>setLanguage(code)}
      title={code==='en'?'English':'Русский'}>{code==='en'?'ENG':'RU'}</button>)}
  </div>
}
