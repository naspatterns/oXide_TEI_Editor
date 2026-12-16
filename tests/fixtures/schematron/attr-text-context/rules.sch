<?xml version="1.0" encoding="UTF-8"?>
<schema xmlns="http://purl.oclc.org/dsdl/schematron">
  <pattern>
    <rule context="chapter/@n">
      <assert test="number(.) &gt; 0">@n must be a positive number.</assert>
    </rule>
  </pattern>
  <pattern>
    <rule context="p/text()">
      <report test="contains(., 'TODO')" role="warning">Unfinished text.</report>
    </rule>
  </pattern>
</schema>
