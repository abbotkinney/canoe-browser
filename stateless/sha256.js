const SHA256_K=[0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2];
export function sha256Bytes(input){
 const n=input.length,total=Math.ceil((n+9)/64)*64,b=new Uint8Array(total);b.set(input);b[n]=128;
 const dv=new DataView(b.buffer),bits=n*8;dv.setUint32(total-8,Math.floor(bits/4294967296));dv.setUint32(total-4,bits>>>0);
 let h=[0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19];const r=(x,k)=>(x>>>k)|(x<<(32-k));
 for(let o=0;o<total;o+=64){const w=new Uint32Array(64);for(let x=0;x<16;x++)w[x]=dv.getUint32(o+x*4);for(let x=16;x<64;x++){const p=w[x-15],q=w[x-2],s0=r(p,7)^r(p,18)^(p>>>3),s1=r(q,17)^r(q,19)^(q>>>10);w[x]=(w[x-16]+s0+w[x-7]+s1)>>>0}
 let [a,c,d,e,f,g,j,k]=h;for(let x=0;x<64;x++){const S1=r(f,6)^r(f,11)^r(f,25),ch=(f&g)^(~f&j),t1=(k+S1+ch+SHA256_K[x]+w[x])>>>0,S0=r(a,2)^r(a,13)^r(a,22),maj=(a&c)^(a&d)^(c&d),t2=(S0+maj)>>>0;k=j;j=g;g=f;f=(e+t1)>>>0;e=d;d=c;c=a;a=(t1+t2)>>>0}
 h=[(h[0]+a)>>>0,(h[1]+c)>>>0,(h[2]+d)>>>0,(h[3]+e)>>>0,(h[4]+f)>>>0,(h[5]+g)>>>0,(h[6]+j)>>>0,(h[7]+k)>>>0]}
 const out=new Uint8Array(32),v=new DataView(out.buffer);h.forEach((x,i)=>v.setUint32(i*4,x));return out;
}
