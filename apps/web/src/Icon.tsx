const paths = {
  key:'M13 11a6 6 0 1 0-1 3l-3 3H6v3H3v-4zM17 7h.01',
  search:'M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 1 1 15 0M16 16l5 5',
  refresh:'M20 10a8 8 0 0 0-14-3L4 10m0-6v6h6m-6 4a8 8 0 0 0 14 3l2-3m0 6v-6h-6',
  dynamic:'M4 4h16v16H4zM8 12h8M12 8v8',
  composite:'M3 3h7v7H3zM14 14h7v7h-7zM10 6h8v8',
  translate:'M3 5h12M9 2v3m3 0c-1 6-4 9-9 12m2-9c1 3 3 5 6 7m1 6 5-13 5 13m-8-5h6',
  summary:'M4 5h16M4 10h16M4 15h10M4 20h7',
  keywords:'M9 3 6 21M18 3l-3 18M3 9h18M2 15h18',
  language:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M2 12h20M12 2c6 5 6 15 0 20-6-5-6-15 0-20',
  weather:'M6 18a4 4 0 0 1 0-8 6 6 0 0 1 12 1 3.5 3.5 0 0 1 0 7Z',
  wikipedia:'M12 6C9 4 5 4 2 5v14c3-1 7-1 10 1 3-2 7-2 10-1V5c-3-1-7-1-10 1v14',
  statistics:'M5 20V10m7 10V4m7 16v-7',
  text:'M4 8V4h16v4m-8-4v16m-4 0h8',
  align:'M3 6h6v5H3zm12-3h6v5h-6zm0 13h6v5h-6zM9 8h3V5h3m-3 3v10h3',
  close:'M6 6l12 12M6 18 18 6', play:'M6 4v16l14-8z',plus:'M12 4v16M4 12h16',
  arrow:'M4 12h16m-6-6 6 6-6 6', down:'M6 9l6 6 6-6',
  trash:'M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7',
  mark:'M3 17 10 5h4L7 17zm7 2 7-12h4l-7 12z'
};
export function Icon({name}:{name:keyof typeof paths}){
  return <svg className="icon" width="17" height="17" viewBox="0 0 24 24" fill={name==='mark'?'currentColor':'none'} stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[name]}/></svg>
}
export function Brand(){return <div className="brand"><Icon name="mark"/>Internet for Agents</div>}
