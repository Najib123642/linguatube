text="A little river runs between the hills. The morning light is soft and warm. The farmer walks to the field with his dog. Children are reading books under the old tree. In the market people sell fresh bread and red apples."
n=0
for v in a b c d; do
  n=$((n+1))
  espeak-ng -v en-us -s 135 -w /tmp/$v.wav "Video number $n. $text $text $text $text"
  ffmpeg -loglevel error -y -f lavfi -i color=c=0x335577:s=320x180:r=10 -i /tmp/$v.wav -shortest -c:v libx264 -pix_fmt yuv420p -c:a aac /tmp/$v.mp4
done
ls -l /tmp/*.mp4
