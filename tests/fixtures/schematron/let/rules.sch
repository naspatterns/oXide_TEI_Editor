<?xml version="1.0" encoding="UTF-8"?>
<schema xmlns="http://purl.oclc.org/dsdl/schematron" queryBinding="xslt">
  <let name="minChapters" value="2"/>
  <pattern id="book">
    <let name="label" value="'Chapter'"/>
    <rule context="book">
      <assert test="count(chapter) &gt;= $minChapters">A book needs at least <value-of select="$minChapters"/> chapters.</assert>
    </rule>
    <rule context="chapter">
      <let name="t" value="normalize-space(@title)"/>
      <let name="len" value="string-length($t)"/>
      <assert test="$len &gt; 0"><value-of select="$label"/> number <value-of select="@n"/> needs a title.</assert>
      <report test="starts-with($t, 'Draft')" role="warning">Title starts with Draft.</report>
    </rule>
  </pattern>
</schema>
