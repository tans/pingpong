const assert=require('node:assert/strict');
const {chromium}=require('playwright');
(async()=>{
 const browser=await chromium.launch({args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
 try{
  const page=await browser.newPage({viewport:{width:980,height:720}});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.goto(process.argv[2],{waitUntil:'domcontentloaded'});
  await page.locator('#start-match').click({timeout:25000});
  // Aim out of play via the actual control. A miss must score and schedule
  // another serve, including after the seventh ball and up to match point.
  for(let i=0;i<10;i++)await page.keyboard.press('ArrowLeft');
  await page.waitForFunction(()=>document.querySelector('#match-ui')?.dataset.phase==='finished',null,{timeout:100000});
  const score=await page.locator('#scoreline').textContent();
  assert.ok(/你 11 : |: 11 SMILE/.test(score),score);
  assert.deepEqual(errors,[]);
  await page.locator('#start-match').click();
  await page.waitForFunction(()=>document.querySelector('#match-ui')?.dataset.phase==='flight',null,{timeout:6000});
  assert.match(await page.locator('#scoreline').textContent(),/你 0 : 0 SMILE/);
  console.log('Passed: 11 points without stalling and a new match can start.');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
