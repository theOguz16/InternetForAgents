import { profiles, type SpecialistHandler } from "../../packages/shared/contracts.js";

interface Article {
  missing?:boolean;
  pageid?:number;
  ns:number;
  title:string;
  extract?:string;
  pageprops?:{disambiguation?:string};
}

function sameTitle(a:string,b:string) {
  const clean = (s:string) => s.normalize("NFC").replace(/[_\s]+/g," ").trim().replace(/\.$/,"");
  const left = clean(a), right = clean(b);
  return ["tr","en"].some(locale=>left.toLocaleLowerCase(locale)===right.toLocaleLowerCase(locale));
}

export function wikipedia(request:typeof fetch = fetch):SpecialistHandler {
  return {
    mode:"external",
    async execute({text}) {
      const title = text.trim();
      if (!title || [...title].length > 200 || /[|\r\n]/.test(title)) throw Error("invalid_title");
      const signal = AbortSignal.timeout(10000);
      async function query(params:Record<string,string>):Promise<Article[]> {
        const url = new URL("https://tr.wikipedia.org/w/api.php");
        url.search = new URLSearchParams({
          action:"query", format:"json", formatversion:"2", prop:"extracts|pageprops",
          exintro:"1", explaintext:"1", redirects:"1", ...params
        }).toString();
        const response = await request(url,{
          redirect:"error", signal,
          headers:{"User-Agent":"InternetForAgents/1.0 (https://github.com/theOguz16/InternetForAgents)"}
        });
        if (!response.ok) throw Error("wikipedia_unavailable");
        const data = await response.json();
        if (data.error) throw Error("wikipedia_unavailable");
        return data.query?.pages ?? [];
      }
      let [article] = await query({titles:title});
      if (article?.missing) {
        // Arama sırası tek başına yeterli değil. Yalnızca aynı başlığı kabul et.
        const pages = await query({generator:"search",gsrsearch:title,gsrlimit:"5",exlimit:"5"});
        const matches = pages.filter(page=>sameTitle(page.title,title));
        if (matches.length !== 1) throw Error("article_unavailable");
        article = matches[0];
      }
      if (!article || article.ns!==0 || !Number.isSafeInteger(article.pageid) || !article.pageid ||
          article.pageprops?.disambiguation!==undefined || !article.extract?.trim()) throw Error("article_unavailable");
      const chars = [...article.extract.trim()];
      const excerpt = chars.length>3000 ? chars.slice(0,2999).join("")+"…" : chars.join("");
      return {profile:profiles.wikipedia,mode:"external",output:{
        text:excerpt,title:article.title,source:"https://tr.wikipedia.org/?curid="+article.pageid
      }};
    }
  };
}
export const handler = wikipedia();
