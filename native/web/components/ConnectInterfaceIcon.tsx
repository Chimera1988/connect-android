type IconName = 'back' | 'close' | 'sound' | 'sound-off';

export default function ConnectInterfaceIcon({ name, size = 22 }: { name: IconName; size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false"
    data-connect-interface-icon={name} style={{verticalAlign:'middle'}}>
    {name === 'back' ? <path d="m14.7 5-7 7 7 7"/> :
      name === 'close' ? <path d="M5 5 19 19M19 5 5 19"/> :
      <>
        <path d="M4 9h4l5-4v14l-5-4H4z"/>
        {name === 'sound-off' ? <path d="m17 9 5 6m0-6-5 6"/> : <path d="M17 9a5 5 0 0 1 0 6M19 6a9 9 0 0 1 0 12"/>}
      </>}
  </svg>;
}
