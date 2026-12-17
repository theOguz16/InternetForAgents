import { profiles, type SpecialistHandler } from "../../packages/shared/contracts.js";

interface Article {
  pageid?:number;
  ns:number;
  title:string;
  extract?:string;
  pageprops?:{disambiguation?:string};
}

export function wikipedia(request:typeof fetch = fetch):SpecialistHandler {
  return {
    mode:"external",
    async execute({text}) {
      const title = text.trim();
      if (!title || [...title].length > 200 || /[|\r\n]/.test(title)) throw Error("invalid_title");
      const url = new URL("https://tr.wikipedia.org/w/api.php");
      url.search = new URLSearchParams({
        action:"query", format:"json", formatversion:"2", prop:"extracts|pageprops",
        exintro:"1", explaintext:"1", redirects:"1", titles:title,
      }).toString();
      const response = await request(url,{
        redirect:"error", signal:AbortSignal.timeout(10000),
        headers:{"User-Agent":"InternetForAgents/1.0 (https://github.com/theOguz16/InternetForAgents)"}
      });
      if (!response.ok) throw Error("wikipedia_unavailable");
      const article:Article|undefined = (await response.json()).query?.pages?.[0];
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
