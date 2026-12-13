# Deliberately broken complex links

[Multiline
label](
  missing-multiline.md
  "Title (with parentheses)"
)
[Full reference][ Missing
  reference ]
[collapsed][] and [shortcut].
[Escaped \[label\]](missing\!file\(one\).md)
[Nested parentheses](missing(one(two(three))).md)
![Image](missing-image(one(two)).svg)
![Reference image][picture]
[![Linked image](missing-thumbnail.svg)](missing-wrapper.md)
[Multiline anchor](
  #missing-anchor
)

[missing reference]:
  missing-reference(one(two)).md
  "Reference title"
[collapsed]: missing-collapsed.md
[shortcut]: missing-shortcut.md
[picture]: missing-reference-image.svg
[unused]: missing-unused.md

\[Literal link](missing-literal.md)
!\[Literal image](missing-literal.svg)

~~~markdown
[Not a link](missing-fenced.md)
~~~
