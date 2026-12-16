<?xml version="1.0" encoding="UTF-8"?>
<schema xmlns="http://purl.oclc.org/dsdl/schematron" queryBinding="xslt2">
  <pattern>
    <rule context="chapter">
      <let name="pointers" value="tokenize(normalize-space(@ana), ' ')"/>
      <assert test="every $p in $pointers satisfies starts-with($p, '#')">Every @ana pointer must start with #.</assert>
      <assert test="matches(@n, '^[0-9]+$')">@n must be digits.</assert>
      <report test="count(//chapter[@n eq current()/@n]) gt 1">Duplicate chapter number <value-of select="@n"/>.</report>
    </rule>
  </pattern>
</schema>
