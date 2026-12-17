// Navigate the production HUD through its single entry point.
module.exports=async function clickGameMenuItem(page,label) {
  const dialog=page.getByRole("dialog",{name:"Game menu",exact:true});
  if(!await dialog.isVisible()) await page.getByRole("button",{name:"Menu",exact:true}).click();
  const name=label==="Graphics quality" ? /^Graphics quality/ : label;
  await dialog.getByRole("button",{name,exact:label!=="Graphics quality"}).click();
};
