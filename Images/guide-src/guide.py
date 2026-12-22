import os,json,subprocess
from pathlib import Path
from reportlab.pdfgen.canvas import Canvas
from reportlab.pdfbase import pdfmetrics as pm
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.lib.colors import HexColor as color
import pypdfium2 as pdf
os.chdir(Path(__file__).parent)
subprocess.run(['node','panels.js'],check=True)
for n,t in [('r','Arial'),('b','Arial Bold'),('u','Arial Unicode')]:pm.registerFont(TTFont(n,'/System/Library/Fonts/Supplemental/'+t+'.ttf'))
dest='../PDC Helper Guide.pdf'
c=Canvas(dest,pagesize=(800,650));c.setTitle('PDC Helper 0.5.0 • A listening guide')
white='#f7f8fa';green='#70dfae';amber='#ffc36a';blue='#89c8ff';dim='#bac2ce'
VERSION=open('../../src/VERSION').read().strip()
def text(x,y,s,sz=13,col=white,font='r'):
 c.setFillColor(color(col));c.setFont(font,sz);c.drawString(x,650-y,s)
def panel(name):
 c.saveState();c.translate(48,650-124)
 for op,*a in json.load(open(name+'.json')):
  if op=='set_source_rgba':c.setFillColorRGB(*a[:3])
  elif op=='select_font_face':font='b' if 'Bold' in a[0] else 'r'
  elif op=='set_font_size':sz=a[0]
  elif op=='move_to':x,y=a
  elif op=='show_text':
   if a[0]==VERSION:x+=8   # Arial's title is a little wider than Live's
   c.setFont('u' if a[0] in ['↻'] or '▾' in a[0] else font,sz);c.drawString(x,-y,a[0])
  elif op in ['rectangle','rectangle_rounded','ellipse']:
   x,y,w,h=a[:4]
   if op=='ellipse':c.ellipse(x,-y-h,x+w,-y,stroke=0,fill=1)
   else:c.roundRect(x,-y-h,w,h,a[4] if len(a)>4 else 0,stroke=0,fill=1)
 if name in ['selected','suggest']:
  labels=['LFO Offset' if name=='selected' else 'Phase','Phase ° −','Cycle: from device','Options','0']
  for b in json.load(open('../../src/patcher.json'))['patcher']['boxes']:
   b=b['box']
   if b['id'] not in ['pmenu','mode','cycle','options','amount']:continue
   x,y,w,h=b['presentation_rect'];c.setFillColor(color('#414145'));c.rect(x,-y-h,w,h,stroke=0,fill=1)
   c.setFillColor(color(white));c.setFont('r',9);c.drawString(x+4,-y-11,labels[['pmenu','mode','cycle','options','amount'].index(b['id'])])
   if b['id']!='amount':c.setFont('u',9);c.drawString(x+w-12,-y-11,'▼')
 c.restoreState()
def page(i,name,title,sub,blocks,note):
 c.setFillColor(color('#10161e'));c.rect(0,0,800,650,stroke=0,fill=1)
 text(48,36,'PDC HELPER    /     0.5.0                                             ABLETON LIVE     /     MAX FOR LIVE',11,green,'b')
 text(711,36,'0%d / 06'%i,11,dim,'b')
 text(48,75,title,28,white,'b');text(48,101,sub,14,dim)
 panel(name)
 text(48,310,'Panel illustration from the device code. The example Set uses simulated devices and values.',10,dim)
 for j,(heading,body) in enumerate(blocks):
  x=48+362*(j%2);y=352+117*(j//2)
  text(x,y,heading,15,[green,blue,amber,white][j],'b')
  lines=['']
  for word in body.split():
   s=(lines[-1]+' '+word).strip()
   if pm.stringWidth(s,'r',13)>336:lines.append(word)
   else:lines[-1]=s
  assert len(lines)<=5,(heading,lines)
  for k,line in enumerate(lines):text(x,y+22+17*k,line,13,dim)
 c.setFillColor(color('#1e3036'));c.roundRect(48,25,704,43,6,stroke=0,fill=1)
 assert pm.stringWidth(note,'b',12)<680
 text(62,608,note,12,green,'b');c.showPage()
page(1,'overview','Find the effect that runs early','A plug-in can delay the sound while a synced effect farther down the chain keeps following the beat.',[
('1   Load one copy','Open a copy of your Set. Drag the .amxd onto Main and wait for the scan to finish. Keep Live’s Delay Compensation on. Use one per Set.'),
('2   Read the two columns','Early by estimates the latency ahead of the effect. Correction shows what PDC Helper is doing about it. An estimate alone cannot tell you whether a plug-in already compensates internally.'),
('3   Start with Needs attention','Click the summary or open the menu above the list. Amber means a possible fix is waiting. Red flags a problem. Grey can mean no correction is needed or no usable control was found.'),
('4   Listen to a green row','Green means the device is applying a correction. Loop a short passage and compare the rhythmic movement against a kick or the metronome. Check the first beat as well as later bars.')],
'Wait for the scan and check the first beat. Exporting immediately after loading can miss the correction.')
page(2,'selected','Check an automatic link','Select a row to see its controls. Double-click it to jump to the device in Live.',[
('What moves','Auto-link looks for LFO Offset on supported synced Auto Pan, Auto Filter and Shifter devices. PDC Helper adds modulation on top of your knob setting. In Live 13 renders, all three followed tempo changes. Auto Filter can be early for the rest of one sweep when the tempo changes.'),
('Compare on the same loop','Hold the bypass button to hear the original timing. Release it to restore the correction. Unlink removes the link. Turning the entire device off releases its corrections.'),
('Choose the right cycle','Cycle means one full repeat of the modulation. At 120 BPM, an eighth note lasts 250 ms. A 10 ms delay is 4% of that cycle, or 14.4 degrees. The wrong cycle gives the wrong correction.'),
('Check automation','Listen near the point where phase wraps from 360° to 0°. For Auto Pan, a synced rate change during playback can keep the starting cycle until you stop and restart. Test both playback and export.')],
'The modulation ring shows the adjustment. Keep your original automation and compare before committing.')
page(3,'test','Measure it with Test this','Find out in about 30 seconds whether a correction works, instead of judging by ear.',[
('1   Start the test','Select an effect that is behind latency and press play in Live. Click Test this, then Start test. You won’t hear the test noise: the track is silent until the test is over.'),
('2   Let it play','PDC Helper adds its PDC Probes to the track, takes up to three readings and removes them again. The panel shows each step. Don’t edit or record until it is done. Stop ends the test early.'),
('3   Read the result','It says how early the effect runs without the correction and with it. If you were trying out a knob and it works, click Link it. A purple note means the knob’s steps can’t get any closer.'),
('4   What it can’t measure','Pitch effects such as Shifter, effects without a beat-synced change in level or filtering, and latency that comes from an instrument or another track. Check those by ear.')],
'The first test saves a PDC Probe file next to PDC Helper. That is the helper device it loads.')
page(4,'suggest','What is a blue “possible fix”?','A blue row names a control that might fix the timing. PDC Helper can’t confirm it, so try it by ear first.',[
('1   Find the knob','Open the plug-in. If needed, expose its parameter using Live’s Configure button. Rescan and select the row. The example called Shaper Plug is fictional.'),
('2   Test a small change','Note the original value. While the loop plays, move the knob slightly and restore it. The whole pulse should move earlier or later against the beat. If only the stereo width or shape changes, leave it unlinked.'),
('3   Preview the correction','Choose the control and its units. Check the sign and cycle. Hold the try button, then release it. Click Link it only if the timing improves. Use Unlink if it sounds worse.'),
('4   Know when to stop','A plug-in with no usable timing control may need an update from its developer. A stereo phase knob cannot substitute for timeline offset. Avoid correcting the same target with two devices.')],
'If you cannot hear the pulse move in time, skip it. A blue row needs no action.')
page(5,'menu','Trace a route in a large Set','Check which track adds the delay before deciding which effect to adjust.',[
('Focus on one track','Select the track in Live, then return to the track holding PDC Helper. Open the list menu and choose Track followed by the track name. Linked shows the targets you already connected.'),
('Find the source','Choose Latency sources. Check racks, sends, groups and Audio From or Audio To. Give tracks distinct names. After moving devices, use the circular arrow and wait for the scan to finish.'),
('Read the performance numbers','Enable Sort by most early first. The two times show scan work and elapsed time including pauses. Peak is the longest scheduler tick observed. Calls counts Live API methods over the scan window.'),
('Before exporting','Compare a short render with playback. Check tempo changes, jumps, loops and the first bar. Feedback, hidden sidechains, low-latency monitoring and unreported plug-in delays can defeat an estimate.')],
'When reporting a problem, include the Live version, plug-in format, routing, tempo and a short audio example.')
c.setFillColor(color('#10161e'));c.rect(0,0,800,650,stroke=0,fill=1)
text(48,36,'PDC HELPER    /     0.5.0                                             ABLETON LIVE     /     MAX FOR LIVE',11,green,'b')
text(711,36,'06 / 06',11,dim,'b')
text(48,78,'Check the beat where the tempo changes',27,white,'b')
text(48,107,'Offline timing measurements in Live 13.0b32 on Mac, with 10 ms of lookahead.',14,dim)
for y,title,items in [
 (163,'Auto Pan-Tremolo',[
 'With PDC Helper on Main, stable sections of the routed tests matched the reference within',
 '0.03 ms. The routes included a bus, Pre FX and Post FX taps, and nested groups.',
 'In a 33-track Set, 26 extra clips each ran through a Compressor rack, EQ Eight and',
 'Saturator. They went to Sends Only so the test tone could be measured on Main.']),
 (300,'What happens at the change itself?',[
 'Auto Pan briefly ran about 2.9 ms late going from 150 to 100 BPM and 3.1 ms early',
 'on the way back. A smaller Set showed the same pattern. With it bypassed,',
 'the modulation stayed about 10 ms early. The largest errors lasted only part of a beat.',
 'For a timing-critical transition, compare a render with Auto Pan before the lookahead.']),
 (436,'Plug-ins with their own clock',[
 'Some LFO-style plug-ins keep their own timeline and give Live no timing control.',
 'In the test, one stayed 10 ms early with PDC Helper on because there was nothing to link.',
 'A fixer made by that plug-in’s developer moved it within about 0.35 ms.',
 'A linked plug-in phase does not follow tempo changes. Check each tempo section by ear.'])]:
 text(48,y,title,17,green,'b')
 for j,t in enumerate(items):
  assert pm.stringWidth(t,'r',14)<704
  text(48,y+28+j*21,t,14,dim)
c.setFillColor(color('#1e3036'));c.roundRect(48,25,704,43,6,stroke=0,fill=1)
text(62,608,'Use one correction per target. Compare the same passage with the same preset and routing.',12,green,'b')
c.showPage()
c.save()
for i,p in enumerate(pdf.PdfDocument(dest)):
 for scale,path in [(1.8,'../guide-'),(.65,'preview-')]:p.render(scale=scale).to_pil().save(path+str(i+1)+'.png')
