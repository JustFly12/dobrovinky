import sys, json, re, html
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
from xml.etree import ElementTree as ET

def local(tag): return tag.rsplit('}', 1)[-1].lower()
def children(e, name): return [x for x in e if local(x.tag) == name]
def val(e, *names):
    for name in names:
        found = children(e, name)
        if found:
            return ''.join(found[0].itertext()).strip()
    return ''
def clean(s): return re.sub(r'\s+', ' ', html.unescape(re.sub(r'<[^>]*>', ' ', s))).strip()
def date(s):
    try:
        try: d = datetime.fromisoformat(s.replace('Z', '+00:00'))
        except ValueError: d = parsedate_to_datetime(s)
        if d.tzinfo is None: return None
        return d.astimezone(timezone.utc).isoformat(timespec='milliseconds').replace('+00:00', 'Z')
    except (ValueError, TypeError, OverflowError): return None
root = ET.fromstring(sys.stdin.read())
if local(root.tag) not in ('rss', 'rdf', 'feed'): raise ValueError('unsupported feed')
items = []
for e in root.iter():
    if local(e.tag) not in ('item', 'entry'): continue
    links = children(e, 'link')
    link = next((x.get('href') for x in links if x.get('href') and x.get('rel', 'alternate') == 'alternate'), None) or (''.join(links[0].itertext()).strip() if links else '')
    image = None
    for x in e.iter():
        if local(x.tag) in ('enclosure', 'content', 'thumbnail') and x.get('url') and (local(x.tag) == 'thumbnail' or x.get('medium') == 'image' or x.get('type', '').startswith('image/')):
            image = x.get('url'); break
    items.append(dict(guid=val(e, 'guid', 'id'), title=clean(val(e, 'title')), link=link, date=date(val(e, 'pubdate', 'published', 'updated', 'date')), description=clean(val(e, 'description', 'summary')), image=image, category=[x.get('term') or clean(''.join(x.itertext())) for x in children(e, 'category')]))
print(json.dumps(items, ensure_ascii=False))
