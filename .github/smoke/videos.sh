set -e
text="A little river runs between the hills. The morning light is soft and warm. The farmer walks to the field with his dog. Children are reading books under the old tree. In the market people sell fresh bread and red apples."
es="Hola a todos. Hoy vamos a visitar el mercado de la ciudad. Queremos comprar fruta fresca y pan caliente. El sol brilla sobre las casas blancas."
espeak-ng -v en-us -s 135 -w /tmp/en.wav "$text $text"
espeak-ng -v es -s 135 -w /tmp/es.wav "$es $es $es"
long=""; for i in $(seq 1 22); do long="$long Part number $i. $text"; done
espeak-ng -v en-us -s 140 -w /tmp/long.wav "$long"
pic="-f lavfi -i color=c=0x335577:s=320x180:r=10"
enc="-c:v libx264 -pix_fmt yuv420p -c:a aac -shortest"
ffmpeg -loglevel error -y $pic -i /tmp/en.wav -i /tmp/es.wav -map 0:v -map 1:a -map 2:a -metadata:s:a:0 language=eng -metadata:s:a:1 language=spa -disposition:a:0 default $enc /tmp/two.mp4
ffmpeg -loglevel error -y $pic -i "$1/two-lang.wav" $enc /tmp/mix.mp4
ffmpeg -loglevel error -y $pic -i /tmp/long.wav $enc /tmp/long.mp4
for f in two mix long; do echo "$f $(ffprobe -v error -show_entries format=duration -of csv=p=0 /tmp/$f.mp4)s"; done
