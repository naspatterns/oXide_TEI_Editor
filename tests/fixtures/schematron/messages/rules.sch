<?xml version="1.0" encoding="UTF-8"?>
<schema xmlns="http://purl.oclc.org/dsdl/schematron">
  <pattern>
    <rule context="chapter">
      <assert test="@title">&lt;<name/>&gt; number <value-of select="@n"/> inside &lt;<name path=".."/>&gt; needs a <emph>title</emph>.</assert>
    </rule>
  </pattern>
</schema>
